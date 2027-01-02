// Generation-projection tests (PGlite): the pending→running→succeeded
// transitions with attempts maintenance, and the
// NULLS-NOT-DISTINCT proof: a brief-kind re-push (null baseline_sha) conflicts
// on the natural key rather than inserting a second row.
import { describe, expect, it } from "vitest";
import {
  createGenerationProjection,
  createIngestRoutines,
  ScopeViolationError,
  type TenantContext,
  type GenerationTarget,
} from "../src/index";
import {
  GenerationFailureCodes,
  GenerationPhases,
  GenerationStatuses,
} from "types/generations";
import { PrStates } from "types/pull-requests";
import {
  GenerationKinds,
  isDatabaseTimestamp,
  isInstallationId,
  isRepoId,
  type InstallationId,
  type RepoId,
  type PullRequestRowId,
} from "../src/types";
import { claimTestRun, succeedTestRun } from "../src/testing";
import {
  brandWith,
  makeBriefTarget,
  registerSharedPglite,
  writeGenerationUpdatedAt,
  seedOpenPullRequest,
} from "./helpers";

const shared = registerSharedPglite();

const TENANT_A: InstallationId = brandWith(isInstallationId, 1000n);
const TENANT_B: InstallationId = brandWith(isInstallationId, 2000n);
const REPO: RepoId = brandWith(isRepoId, 777n);
const CTX_A: TenantContext = { installationId: TENANT_A };
const CTX_B: TenantContext = { installationId: TENANT_B };
const STALE_WRITTEN_AT = new Date("2026-01-01T00:00:00Z");
const SUCCEEDED_AT = new Date("2026-01-01T00:01:00Z");

async function seedProjection() {
  const gen = createGenerationProjection(shared.handle, CTX_A);
  const pr = await seedOpenPullRequest(shared.handle, CTX_A, REPO);
  return { gen, pr };
}

function makeDeltaTarget(pullRequestId: PullRequestRowId): GenerationTarget {
  return {
    pullRequestId,
    kind: GenerationKinds.DELTA,
    headSha: "head",
    baselineSha: "checkpoint",
  };
}

describe("createGenerationProjection status transitions", () => {
  it("pending → running → succeeded, attempts stable, one row", async () => {
    const { gen, pr } = await seedProjection();

    const target = makeDeltaTarget(pr.id);

    const pending = await gen.upsertPending(target);
    expect(pending.status).toBe(GenerationStatuses.PENDING);
    expect(pending.attempts).toBe(0);

    const runId = await claimTestRun(gen, target, {
      phase: GenerationPhases.GENERATING,
    });
    const running = await gen.get(target);
    expect(running?.status).toBe(GenerationStatuses.RUNNING);
    expect(running?.phase).toBe(GenerationPhases.GENERATING);

    const done = await gen.finishRun(target, runId, {
      status: GenerationStatuses.SUCCEEDED,
    });
    if (!done.ok) {
      throw new Error("finishRun failed");
    }
    expect(done.value.status).toBe(GenerationStatuses.SUCCEEDED);
    // A terminal row must not advertise the phase it was mid-way through.
    expect(done.value.phase).toBeNull();
    expect(done.value.attempts).toBe(0);
    expect(done.value.id).toBe(pending.id); // one row throughout
  });

  it("re-queue increments attempts and resets phase/error", async () => {
    const { gen, pr } = await seedProjection();
    const target = makeDeltaTarget(pr.id);

    const first = await gen.upsertPending(target);
    await gen.markFailed(target, {
      code: GenerationFailureCodes.UNKNOWN,
      params: { detail: "boom" },
    });
    const second = await gen.upsertPending(target);

    expect(second.id).toBe(first.id);
    expect(second.attempts).toBe(1);
    expect(second.status).toBe(GenerationStatuses.PENDING);
    expect(second.errorCode).toBeNull();
    expect(second.errorParams).toBeNull();
  });

  it("a null baseline_sha upsert conflicts, proving NULLS NOT DISTINCT", async () => {
    const { gen, pr } = await seedProjection();
    const target = makeBriefTarget(pr.id, "head");

    const first = await gen.upsertPending(target);
    const second = await gen.upsertPending(target);

    expect(second.id).toBe(first.id);
    expect(second.attempts).toBe(1);
    expect(await gen.get(target)).toBeDefined();
  });

  it("rejects upsertPending whose pull_request is in another tenant", async () => {
    const handle = shared.handle;
    const genA = createGenerationProjection(handle, CTX_A);
    const bPr = await seedOpenPullRequest(handle, CTX_B, REPO);

    await expect(
      genA.upsertPending(makeBriefTarget(bPr.id, "head")),
    ).rejects.toBeInstanceOf(ScopeViolationError);
    expect(await genA.get(makeBriefTarget(bPr.id, "head"))).toBeUndefined();
  });

  it("markFailed stores the typed code and sanitizes the detail param", async () => {
    const { gen, pr } = await seedProjection();
    const target = makeBriefTarget(pr.id, "head");
    await gen.upsertPending(target);

    const raw = [
      "connect ECONNREFUSED postgres://user:pass@host/db retrying",
      "    at TCPConnectWrap.afterConnect (node:net:1494:16)",
      "    at processTicksAndRejections (node:internal/process/task_queues:82:21)",
    ].join("\n");
    const failed = await gen.markFailed(target, {
      code: GenerationFailureCodes.UNKNOWN,
      params: { detail: raw },
    });

    if (!failed.ok) {
      throw new Error("markFailed failed");
    }
    expect(failed.value.status).toBe(GenerationStatuses.FAILED);
    expect(failed.value.errorCode).toBe(GenerationFailureCodes.UNKNOWN);
    // One line: the stack trace and the credentialed URL are gone.
    expect(failed.value.errorParams).toEqual({
      detail: "connect ECONNREFUSED [redacted-url] retrying",
    });
  });

  it("drops an empty sanitized detail to null params", async () => {
    const { gen, pr } = await seedProjection();
    const target = makeBriefTarget(pr.id, "head-10");
    await gen.upsertPending(target);
    const failed = await gen.markFailed(target, {
      code: GenerationFailureCodes.UNKNOWN,
      params: { detail: "\nreal message on line two" },
    });
    if (!failed.ok) {
      throw new Error("markFailed failed");
    }
    expect(failed.value.errorCode).toBe(GenerationFailureCodes.UNKNOWN);
    expect(failed.value.errorParams).toBeNull();
  });

  it("markSuperseded is terminal, leaves attempts, clears error", async () => {
    const { gen, pr } = await seedProjection();
    const target = makeDeltaTarget(pr.id);

    await gen.upsertPending(target);
    // A prior failure sets attempts/error; supersession must not disturb either.
    const second = await gen.upsertPending(target); // attempts → 1 (already ran once)
    // A mid-run abort of a run whose lease lapsed: the phase is set.
    await claimTestRun(gen, target, {
      phase: GenerationPhases.GENERATING,
      leaseMs: 0,
    });
    await gen.markFailed(target, {
      code: GenerationFailureCodes.UNKNOWN,
      params: { detail: "boom" },
    });
    const attemptsBefore = second.attempts;

    const superseded = await gen.markSuperseded(target);
    if (!superseded.ok) {
      throw new Error("markSuperseded failed");
    }
    expect(superseded.value.status).toBe(GenerationStatuses.SUPERSEDED);
    // An abort is NOT a failure: attempts untouched, error cleared, and the
    // mid-run phase must not survive into the terminal row.
    expect(superseded.value.attempts).toBe(attemptsBefore);
    expect(superseded.value.errorCode).toBeNull();
    expect(superseded.value.errorParams).toBeNull();
    expect(superseded.value.phase).toBeNull();
  });

  it("supersedeStaleBriefs terminalizes stale briefs and clears the phase", async () => {
    const { gen, pr } = await seedProjection();
    const stale = makeBriefTarget(pr.id, "old-head");
    const current = makeBriefTarget(pr.id, "new-head");

    await gen.upsertPending(stale);
    // The sweep catches it mid-run, its holder's lease lapsed.
    await claimTestRun(gen, stale, {
      phase: GenerationPhases.GENERATING,
      leaseMs: 0,
    });
    await gen.upsertPending(current);
    await succeedTestRun(gen, current);

    const swept = await gen.supersedeStaleBriefs(
      pr.id,
      "new-head",
      await gen.readClock(),
    );
    expect(swept).toBe(1);
    const staleRow = await gen.get(stale);
    expect(staleRow?.status).toBe(GenerationStatuses.SUPERSEDED);
    expect(staleRow?.phase).toBeNull();
    expect(staleRow?.errorCode).toBeNull();
    expect((await gen.get(current))?.status).toBe(GenerationStatuses.SUCCEEDED);
  });

  it("a swept stale brief never shadows the current head", async () => {
    // Live repro from two rapid pushes: the
    // old head's pending row is swept AFTER the new head succeeds, stamping
    // the STALE row with the newest updated_at. "Latest" must still be the
    // current head, or PR-meta reports superseded forever and the wait UX
    // spins on a push that will never finish.
    const { handle } = shared;
    const { gen, pr } = await seedProjection();
    const stale = makeBriefTarget(pr.id, "old-head");
    const current = makeBriefTarget(pr.id, "new-head");

    await gen.upsertPending(stale);
    await gen.upsertPending(current);
    await succeedTestRun(gen, current);
    // Both rows predate the pickup, so the sweep's write is the newest.
    await writeGenerationUpdatedAt(handle, stale, STALE_WRITTEN_AT);
    await writeGenerationUpdatedAt(handle, current, SUCCEEDED_AT);
    const pickedUpAt = await gen.readClock();
    expect(await gen.supersedeStaleBriefs(pr.id, "new-head", pickedUpAt)).toBe(
      1,
    );

    const latest = (await gen.latestBriefForPullRequests([pr.id])).get(pr.id);
    expect(latest?.headSha).toBe("new-head");
    expect(latest?.status).toBe(GenerationStatuses.SUCCEEDED);
  });

  it("listBriefsForPullRequest returns tenant-scoped brief rows only", async () => {
    const { handle } = shared;
    const { gen, pr } = await seedProjection();

    const briefA = makeBriefTarget(pr.id, "head-a");
    const briefB = makeBriefTarget(pr.id, "head-b");
    const delta = {
      pullRequestId: pr.id,
      kind: GenerationKinds.DELTA,
      headSha: "head-b",
      baselineSha: "head-a",
    };
    const first = await gen.upsertPending(briefA);
    await gen.upsertPending(briefB);
    await gen.upsertPending(delta);
    // Re-queue of head-a: same row, created_at must stay the first enqueue.
    await gen.upsertPending(briefA);

    const rows = await gen.listBriefsForPullRequest(pr.id);
    expect(rows.map((row) => row.headSha)).toEqual(["head-a", "head-b"]);
    const rowA = rows.find((row) => row.headSha === "head-a");
    expect(rowA?.createdAt.getTime()).toBe(first.createdAt.getTime());

    expect(
      await createGenerationProjection(handle, CTX_B).listBriefsForPullRequest(
        pr.id,
      ),
    ).toEqual([]);
  });
});

describe("supersedeStaleBriefs against the pickup time", () => {
  const PICKUP_TIME = new Date("2026-03-01T12:00:00.000Z");
  const PICKED_UP_AT = brandWith(
    isDatabaseTimestamp,
    "2026-03-01T12:00:00.000000Z",
  );
  const BEFORE_PICKUP = new Date(PICKUP_TIME.getTime() - 1_000);
  const AFTER_PICKUP = new Date(PICKUP_TIME.getTime() + 1);
  const HEAD_A = "head-a";
  const HEAD_B = "head-b";

  async function seedSweepWorld() {
    const { harness } = shared;
    const gen = createGenerationProjection(harness.handle, CTX_A);
    const pr = await seedOpenPullRequest(harness.handle, CTX_A, REPO);

    async function stampUpdatedAt(headSha: string, at: Date): Promise<void> {
      await harness.raw(
        "update generation set updated_at = $1 where pull_request_id = $2 and head_sha = $3",
        [at.toISOString(), pr.id, headSha],
      );
    }

    return {
      gen,
      pr,
      stampUpdatedAt,
      headA: makeBriefTarget(pr.id, HEAD_A),
      headB: makeBriefTarget(pr.id, HEAD_B),
    };
  }

  it("the sweep leaves a head triggered after the run was picked up", async () => {
    const { gen, pr, stampUpdatedAt, headA, headB } = await seedSweepWorld();
    await gen.upsertPending(headA);
    await succeedTestRun(gen, headA);
    await gen.upsertPending(headB);
    await stampUpdatedAt(HEAD_B, AFTER_PICKUP);

    const swept = await gen.supersedeStaleBriefs(pr.id, HEAD_A, PICKED_UP_AT);

    expect(swept).toBe(0);
    expect((await gen.get(headB))?.status).toBe(GenerationStatuses.PENDING);
  });

  it("the sweep takes a re-triggered older head's replaced successor", async () => {
    const { gen, pr, stampUpdatedAt, headA, headB } = await seedSweepWorld();
    const first = await gen.upsertPending(headA);
    await gen.markSuperseded(headA);
    const successor = await gen.upsertPending(headB);
    await stampUpdatedAt(HEAD_B, BEFORE_PICKUP);
    const retriggered = await gen.upsertPending(headA);
    await succeedTestRun(gen, headA);
    expect(retriggered.id).toBe(first.id);
    expect(successor.id).toBeGreaterThan(retriggered.id);

    const swept = await gen.supersedeStaleBriefs(pr.id, HEAD_A, PICKED_UP_AT);

    expect(swept).toBe(1);
    expect((await gen.get(headB))?.status).toBe(GenerationStatuses.SUPERSEDED);
  });

  it("the sweep takes a row updated exactly at the pickup time", async () => {
    const { gen, pr, stampUpdatedAt, headA, headB } = await seedSweepWorld();
    await gen.upsertPending(headA);
    await succeedTestRun(gen, headA);
    await gen.upsertPending(headB);
    await stampUpdatedAt(HEAD_B, PICKUP_TIME);

    const swept = await gen.supersedeStaleBriefs(pr.id, HEAD_A, PICKED_UP_AT);

    expect(swept).toBe(1);
    expect((await gen.get(headB))?.status).toBe(GenerationStatuses.SUPERSEDED);
  });
});

describe("repo-config origin on the generation row", () => {
  it("recordRepoConfig round-trips; a re-queue through ingest clears it", async () => {
    // PGlite harness: the ingest enqueue needs the graphile_worker stub.
    const { harness } = shared;
    const handle = harness.handle;
    const ctx: TenantContext = {
      installationId: brandWith(isInstallationId, 4200n),
    };
    const ingest = createIngestRoutines(handle, ctx);
    const first = await ingest.triggerGeneration({
      pullRequest: {
        repoId: brandWith(isRepoId, 900n),
        prNumber: 3,
        state: PrStates.OPEN,
      },
      headSha: "h1",
      debounceSeconds: 0,
    });
    const projection = createGenerationProjection(handle, ctx);
    const target = makeBriefTarget(first.pullRequest.id, "h1");

    const runId = await claimTestRun(projection, target);
    const stamped = await projection.recordRepoConfig(
      target,
      runId,
      '{"files":[],"collisions":[]}',
    );
    expect((await projection.releaseClaim(target, runId)).ok).toBe(true);
    expect(stamped.ok).toBe(true);
    expect((await projection.get(target))?.repoConfig).toBe(
      '{"files":[],"collisions":[]}',
    );

    // Re-queue via the PRODUCTION ingest path (not the projection helper):
    // stale origin data must not survive into the fresh attempt.
    await ingest.triggerGeneration({
      pullRequest: {
        repoId: brandWith(isRepoId, 900n),
        prNumber: 3,
        state: PrStates.OPEN,
      },
      headSha: "h1",
      debounceSeconds: 0,
    });
    expect((await projection.get(target))?.repoConfig).toBeNull();
  });
});

describe("getGenerateJobTiming", () => {
  const DEBOUNCE_SECONDS = 60;

  async function triggerWithDebounce(debounceSeconds: number) {
    const { harness } = shared;
    const ingest = createIngestRoutines(harness.handle, CTX_A);
    const triggered = await ingest.triggerGeneration({
      pullRequest: { repoId: REPO, prNumber: 11, state: PrStates.OPEN },
      headSha: "h1",
      debounceSeconds,
    });
    return { harness, pullRequestId: triggered.pullRequest.id };
  }

  it("reports a job whose start time is still ahead", async () => {
    const { harness, pullRequestId } =
      await triggerWithDebounce(DEBOUNCE_SECONDS);
    const projection = createGenerationProjection(harness.handle, CTX_A);

    expect(await projection.getGenerateJobTiming(pullRequestId)).toEqual({
      startsLater: true,
      locked: false,
      hasAttemptsLeft: true,
    });
  });

  it("reports a due job no worker has claimed", async () => {
    const { harness, pullRequestId } = await triggerWithDebounce(0);
    const projection = createGenerationProjection(harness.handle, CTX_A);

    expect(await projection.getGenerateJobTiming(pullRequestId)).toEqual({
      startsLater: false,
      locked: false,
      hasAttemptsLeft: true,
    });
  });

  it("reports a job a worker holds", async () => {
    const { harness, pullRequestId } = await triggerWithDebounce(0);
    await harness.raw("update graphile_worker.jobs set locked_at = now()");
    const projection = createGenerationProjection(harness.handle, CTX_A);

    expect(await projection.getGenerateJobTiming(pullRequestId)).toEqual({
      startsLater: false,
      locked: true,
      hasAttemptsLeft: true,
    });
  });

  it("reports a job graphile spent the attempts of", async () => {
    const { harness, pullRequestId } = await triggerWithDebounce(0);
    await harness.raw(
      "update graphile_worker.jobs set attempts = max_attempts",
    );
    const projection = createGenerationProjection(harness.handle, CTX_A);

    const timing = await projection.getGenerateJobTiming(pullRequestId);

    expect(timing?.hasAttemptsLeft).toBe(false);
  });

  it("returns undefined when the queue holds no job for the PR", async () => {
    const { harness, pullRequestId } = await triggerWithDebounce(0);
    await harness.raw("delete from graphile_worker.jobs");
    const projection = createGenerationProjection(harness.handle, CTX_A);

    const timing = await projection.getGenerateJobTiming(pullRequestId);

    expect(timing).toBeUndefined();
  });

  it("returns undefined for a PR outside the caller's tenant", async () => {
    const { harness, pullRequestId } =
      await triggerWithDebounce(DEBOUNCE_SECONDS);
    const projection = createGenerationProjection(harness.handle, CTX_B);

    const timing = await projection.getGenerateJobTiming(pullRequestId);

    expect(timing).toBeUndefined();
  });
});
