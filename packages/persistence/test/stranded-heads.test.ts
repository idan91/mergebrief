// A job locked with no claim behind it: which heads `requeueStrandedHeads`
// queues again, and that the lock and any run still behind it are left alone.
import { describe, expect, it } from "vitest";
import {
  ClaimOutcomes,
  createArtifactStore,
  createGenerationProjection,
  createIngestRoutines,
  isGrantRowId,
  isReviewerId,
  requeueStrandedHeads,
  type ScopeContext,
} from "../src/index";
import {
  claimTestRun,
  failTestRun,
  setTestDailyCap,
  succeedTestRun,
  TEST_RUN_MODEL,
  TEST_SETTINGS_REVISION,
} from "../src/testing";
import { GenerationFailureCodes, PrStates } from "types";
import {
  brandWith,
  GATE_CTX,
  GATE_HEAD_SHA,
  GATE_REPO_ID,
  makeBriefTarget,
  registerSharedPglite,
} from "./helpers";

const shared = registerSharedPglite();
const LEASE_MS = 120_000;
const LAPSED_LEASE_MS = -1000;
const OLD_LOCK = "3 minutes";
const RECENT_LOCK = "1 minute";

async function seedQueuedHead(ctx: ScopeContext = GATE_CTX) {
  const ingest = createIngestRoutines(shared.handle, ctx);
  const triggered = await ingest.triggerGeneration({
    pullRequest: { repoId: GATE_REPO_ID, prNumber: 7, state: PrStates.OPEN },
    headSha: GATE_HEAD_SHA,
    debounceSeconds: 0,
    grantId: brandWith(isGrantRowId, 9n),
  });
  const pullRequestId = triggered.pullRequest.id;
  return {
    ingest,
    pullRequestId,
    projection: createGenerationProjection(shared.handle, ctx),
    target: makeBriefTarget(pullRequestId, GATE_HEAD_SHA),
  };
}

/** Locks the task's job as a worker that picked it up `age` ago left it. */
async function lockJob(age: string, task = "generate", attempts = 1) {
  await shared.client.query(
    "update graphile_worker.jobs set attempts = $1, locked_at = now() - $2::interval where task_identifier = $3",
    [attempts, age, task],
  );
}

/** Moves the head's last sign of life back to when a worker that died sent it. */
async function silenceUnclaimedRun() {
  await shared.client.query(
    "update generation set unclaimed_run_seen_at = now() - $1::interval",
    [OLD_LOCK],
  );
}

async function readJobs(): Promise<Record<string, unknown>[]> {
  const read = await shared.client.query<Record<string, unknown>>(
    "select task_identifier as task, key, locked_at is not null as locked, max_attempts, payload->>'head_sha' as head from graphile_worker.jobs order by id",
  );
  return read.rows;
}

describe("requeueStrandedHeads", () => {
  it("queues a head beside the lock its worker left before the claim", async () => {
    const { pullRequestId } = await seedQueuedHead();
    await lockJob(OLD_LOCK);

    expect(await requeueStrandedHeads(shared.handle)).toBe(1);

    expect(await readJobs()).toEqual([
      expect.objectContaining({ key: null, locked: true }),
      {
        task: "generate",
        key: `generate:${pullRequestId}`,
        locked: false,
        max_attempts: 2,
        head: GATE_HEAD_SHA,
      },
    ]);
  });

  it("queues a stranded head once", async () => {
    await seedQueuedHead();
    await lockJob(OLD_LOCK);
    await requeueStrandedHeads(shared.handle);

    expect(await requeueStrandedHeads(shared.handle)).toBe(0);
    expect(await readJobs()).toHaveLength(2);
  });

  it("lets one of a paused run and its replacement claim", async () => {
    const { projection, target } = await seedQueuedHead();
    await setTestDailyCap(shared.handle, 10);
    await lockJob(OLD_LOCK);
    await requeueStrandedHeads(shared.handle);
    const claim = {
      target,
      leaseMs: LEASE_MS,
      from: new Date(0),
      to: new Date("2100-01-01"),
      settingsRevision: TEST_SETTINGS_REVISION,
      runModel: TEST_RUN_MODEL,
    };

    const replacement = await projection.claimRun(claim);
    const paused = await projection.claimRun(claim);

    expect(replacement).toMatchObject({
      value: { kind: ClaimOutcomes.CLAIMED },
    });
    expect(paused).toMatchObject({ value: { kind: ClaimOutcomes.RUNNING } });
  });

  it("leaves a job locked for under two minutes", async () => {
    await seedQueuedHead();
    await lockJob(RECENT_LOCK);

    expect(await requeueStrandedHeads(shared.handle)).toBe(0);
  });

  it("leaves a head whose unclaimed run still reports, its retry included", async () => {
    const { projection, target } = await seedQueuedHead();
    await lockJob(OLD_LOCK);
    await projection.stampUnclaimedRunSeen(target);
    expect(await requeueStrandedHeads(shared.handle)).toBe(0);

    await silenceUnclaimedRun();
    expect(await requeueStrandedHeads(shared.handle)).toBe(1);

    await lockJob(OLD_LOCK);
    await projection.stampUnclaimedRunSeen(target);
    expect(await requeueStrandedHeads(shared.handle)).toBe(0);
    expect(await readJobs()).toHaveLength(2);
  });

  it("leaves a head a live claim holds", async () => {
    const { projection, target } = await seedQueuedHead();
    await claimTestRun(projection, target);
    await lockJob(OLD_LOCK);

    expect(await requeueStrandedHeads(shared.handle)).toBe(0);
  });

  it("leaves a finished head whose run still holds its job", async () => {
    const { projection, target } = await seedQueuedHead();
    await succeedTestRun(projection, target);
    await lockJob(OLD_LOCK);

    expect(await requeueStrandedHeads(shared.handle)).toBe(0);
  });

  it("leaves a head with a stored brief, whose run pays without a claim", async () => {
    const { pullRequestId } = await seedQueuedHead();
    await createArtifactStore(shared.handle, GATE_CTX).briefs.write({
      pullRequestId,
      baseSha: "b".repeat(40),
      headSha: GATE_HEAD_SHA,
      headIndex: 1,
      commitCount: 1,
      provider: "stub",
      model: "stub",
      effort: "low",
      bodyVersion: 1,
      body: "{}",
      usedGroupIds: [],
    });
    await lockJob(OLD_LOCK);

    expect(await requeueStrandedHeads(shared.handle)).toBe(0);
  });

  it("queues a retry of a failure that may clear, never one it cannot help", async () => {
    const { projection, target } = await seedQueuedHead();
    await failTestRun(projection, target, {
      code: GenerationFailureCodes.PROVIDER_RATE_LIMIT,
    });
    await lockJob(OLD_LOCK);
    expect(await requeueStrandedHeads(shared.handle)).toBe(1);

    await shared.client.query(
      "update generation set error_code = 'output-secret'",
    );
    await lockJob(OLD_LOCK);
    expect(await requeueStrandedHeads(shared.handle)).toBe(0);
  });

  it("stops at a job that spent its attempts", async () => {
    await seedQueuedHead();
    await lockJob(OLD_LOCK, "generate", 3);

    expect(await requeueStrandedHeads(shared.handle)).toBe(0);
  });

  it("leaves a closed pull request", async () => {
    await seedQueuedHead();
    await lockJob(OLD_LOCK);
    await shared.client.query("update pull_request set state = 'closed'");

    expect(await requeueStrandedHeads(shared.handle)).toBe(0);
  });

  it("leaves an owner's pasted pull request", async () => {
    await seedQueuedHead({ ownerUserId: brandWith(isReviewerId, 555n) });
    await lockJob(OLD_LOCK);

    expect(await requeueStrandedHeads(shared.handle)).toBe(0);
  });

  it("keeps a large run on the large pool", async () => {
    const { ingest, pullRequestId } = await seedQueuedHead();
    await lockJob(RECENT_LOCK);
    await ingest.routeToLargePool({
      pullRequestId,
      headSha: GATE_HEAD_SHA,
      recovering: false,
    });
    await lockJob(OLD_LOCK, "generate-large");

    expect(await requeueStrandedHeads(shared.handle)).toBe(1);

    const jobs = await readJobs();
    expect(jobs.at(-1)).toMatchObject({
      task: "generate-large",
      key: `generate:${pullRequestId}`,
      locked: false,
    });
  });

  it("queues a takeover again when its own worker died before the claim", async () => {
    const { ingest, projection, pullRequestId, target } =
      await seedQueuedHead();
    await claimTestRun(projection, target, { leaseMs: LAPSED_LEASE_MS });
    await ingest.scheduleClaimRecovery({
      pullRequestId,
      headSha: GATE_HEAD_SHA,
      delaySeconds: 0,
    });
    await lockJob(OLD_LOCK);
    expect(await requeueStrandedHeads(shared.handle)).toBe(0);

    await lockJob(OLD_LOCK, "recover-generation");
    expect(await requeueStrandedHeads(shared.handle)).toBe(1);

    const jobs = await readJobs();
    expect(jobs.at(-1)).toMatchObject({
      task: "recover-generation",
      key: `recover-generation:${pullRequestId}:${GATE_HEAD_SHA}`,
      locked: false,
      max_attempts: 2,
    });
  });
});
