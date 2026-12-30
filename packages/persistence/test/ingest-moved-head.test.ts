// A run that finds its pull request on another head queues that head itself:
// the push's own webhook may have been lost.
import { beforeEach, describe, expect, it } from "vitest";
import { GenerationStatuses } from "types/generations";
import { PrStates } from "types/pull-requests";
import {
  createIngestRoutines,
  type QueueMovedHeadInput,
  type TriggerGenerationInput,
} from "../src/stores/ingest";
import { parseTenantContext } from "../src/stores/scope-context";
import {
  createTenantRepository,
  type PullRequestRow,
} from "../src/stores/tenant";
import type { PgliteHarness } from "../src/testing";
import { isRepoId } from "../src/types";
import { brandWith, registerSharedPglite } from "./helpers";

const CTX = parseTenantContext({ installationId: 100n });
const OTHER_CTX = parseTenantContext({ installationId: 999n });
const LEFT_HEAD = "b".repeat(40);
const FOUND_HEAD = "c".repeat(40);
const WEBHOOK_HEAD = "d".repeat(40);
const PULL_REQUEST = {
  repoId: brandWith(isRepoId, 200n),
  prNumber: 7,
  repoSlug: "acme/widgets",
  title: "feat: add widgets",
  baseSha: "f".repeat(40),
  state: PrStates.OPEN,
};

describe("queueMovedHead", () => {
  const shared = registerSharedPglite();
  let harness: PgliteHarness;

  beforeEach(() => {
    harness = shared.harness;
  });

  async function pushHead(
    headSha: string,
    options: Partial<TriggerGenerationInput> = {},
  ): Promise<PullRequestRow> {
    const outcome = await createIngestRoutines(
      harness.handle,
      CTX,
    ).triggerGeneration({
      pullRequest: { ...PULL_REQUEST, githubUpdatedAt: new Date() },
      headSha,
      ...options,
    });
    return outcome.pullRequest;
  }

  async function queueFoundHead(
    pr: PullRequestRow,
    overrides: Partial<QueueMovedHeadInput> = {},
    ctx = CTX,
  ): Promise<boolean> {
    const outcome = await createIngestRoutines(
      harness.handle,
      ctx,
    ).queueMovedHead({
      pullRequestId: pr.id,
      leftHeadSha: LEFT_HEAD,
      pullRequest: {
        ...PULL_REQUEST,
        liveRead: { readAt: new Date(), headSha: FOUND_HEAD },
      },
      headSha: FOUND_HEAD,
      ...overrides,
    });
    return outcome.queued;
  }

  async function requestLeftHead(): Promise<void> {
    await harness.raw(
      "update generation set generate_requested_at = now() where head_sha = $1",
      [LEFT_HEAD],
    );
  }

  async function readHeads(): Promise<Record<string, unknown>[]> {
    return harness.raw(
      "select head_sha, status, generate_requested_at is not null as requested from generation order by head_sha",
    );
  }

  async function readJobHeads(): Promise<unknown[]> {
    const jobs = await harness.raw(
      "select payload->>'head_sha' as head from graphile_worker.jobs where task_identifier = 'generate' and locked_at is null",
    );
    return jobs.map((job) => job["head"]);
  }

  it("queues the found head with a pending row", async () => {
    const pr = await pushHead(LEFT_HEAD);

    expect(await queueFoundHead(pr)).toBe(true);

    expect(await readJobHeads()).toEqual([FOUND_HEAD]);
    expect(await readHeads()).toContainEqual({
      head_sha: FOUND_HEAD,
      status: GenerationStatuses.PENDING,
      requested: false,
    });
  });

  it("carries a Generate request over to the found head", async () => {
    const pr = await pushHead(LEFT_HEAD);
    await requestLeftHead();

    await queueFoundHead(pr);

    expect(await readHeads()).toContainEqual({
      head_sha: FOUND_HEAD,
      status: GenerationStatuses.PENDING,
      requested: true,
    });
  });

  it("still waits for a push burst when it carries a request", async () => {
    const pr = await pushHead(LEFT_HEAD);
    await requestLeftHead();
    await harness.raw("truncate graphile_worker.jobs");

    await queueFoundHead(pr);

    const jobs = await harness.raw(
      "select run_at > created_at as waits from graphile_worker.jobs where task_identifier = 'generate'",
    );
    expect(jobs).toEqual([{ waits: true }]);
  });

  it("leaves behind a request a run already acted on", async () => {
    const pr = await pushHead(LEFT_HEAD);
    await requestLeftHead();
    await harness.raw("update generation set claims = 1");

    await queueFoundHead(pr);

    expect(await readHeads()).toContainEqual({
      head_sha: FOUND_HEAD,
      status: GenerationStatuses.PENDING,
      requested: false,
    });
  });

  it("leaves behind the request of a finished brief", async () => {
    const pr = await pushHead(LEFT_HEAD);
    await requestLeftHead();
    await harness.raw("update generation set status = 'succeeded'");

    await queueFoundHead(pr);

    expect(await readHeads()).toContainEqual({
      head_sha: FOUND_HEAD,
      status: GenerationStatuses.PENDING,
      requested: false,
    });
  });

  it("waits the draft window once a brief succeeded", async () => {
    const pr = await pushHead(LEFT_HEAD);
    await harness.raw("update generation set status = 'succeeded'");
    await harness.raw("truncate graphile_worker.jobs");

    await queueFoundHead(pr, { regenerationDebounceSeconds: 600 });

    const [job] = await harness.raw(
      "select extract(epoch from (run_at - now()))::float8 as delay from graphile_worker.jobs where task_identifier = 'generate'",
    );
    expect(Number(job?.["delay"])).toBeGreaterThan(500);
  });

  it("keeps one job when the push's webhook lands after all", async () => {
    const pr = await pushHead(LEFT_HEAD);
    await queueFoundHead(pr);

    await pushHead(FOUND_HEAD);

    expect(await readJobHeads()).toEqual([FOUND_HEAD]);
  });

  it("queues nothing once a webhook named a newer head", async () => {
    const pr = await pushHead(LEFT_HEAD);
    await pushHead(WEBHOOK_HEAD);

    expect(await queueFoundHead(pr)).toBe(false);

    expect(await readJobHeads()).toEqual([WEBHOOK_HEAD]);
    const heads = await readHeads();
    expect(heads.map((head) => head["head_sha"])).toEqual([
      LEFT_HEAD,
      WEBHOOK_HEAD,
    ]);
  });

  it("keeps the found head waiting for an approval still owed", async () => {
    const pr = await pushHead(LEFT_HEAD, { requiresTriggerApproval: true });

    await queueFoundHead(pr);

    expect(await readHeads()).toContainEqual({
      head_sha: FOUND_HEAD,
      status: GenerationStatuses.AWAITING_TRIGGER,
      requested: false,
    });
  });

  it("queues nothing for a pull request closed meanwhile", async () => {
    const pr = await pushHead(LEFT_HEAD);
    await createTenantRepository(harness.handle, CTX).pullRequests.upsert({
      repoId: pr.repoId,
      prNumber: pr.prNumber,
      state: PrStates.CLOSED,
      closedAt: new Date(),
    });

    expect(await queueFoundHead(pr)).toBe(false);
  });

  it("queues nothing for another installation's pull request", async () => {
    const pr = await pushHead(LEFT_HEAD);

    expect(await queueFoundHead(pr, {}, OTHER_CTX)).toBe(false);

    expect(await readJobHeads()).toEqual([LEFT_HEAD]);
  });
});
