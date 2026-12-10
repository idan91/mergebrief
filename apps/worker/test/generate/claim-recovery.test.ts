import { describe, expect, it } from "vitest";
import { createI18n } from "i18n";
import {
  createGenerationProjection,
  createTenantRepository,
  parseScopeContext,
  type PullRequestRow,
} from "persistence";
import { FakeFailures, type FakeGitHub } from "github/testing";
import { claimTestRun } from "persistence/testing";
import {
  GenerationFailureCodes,
  GenerationStatuses,
  PrStates,
  type Effort,
} from "types";
import type { z } from "zod/v4";
import type { GenerateRequest, Generator } from "generators";
import {
  BASE,
  captureLogger,
  ctx,
  FIRST_ATTEMPT,
  harness,
  HEAD_1,
  HEAD_2,
  LAST_ATTEMPT,
  listCommentCalls,
  makeConnectionError,
  makeGitHub,
  makeRecoveryTask,
  makeRepoId,
  makeReviewerId,
  makeTarget,
  makeTask,
  PR_REF,
  readLiveBodies,
  SECOND_ATTEMPT,
  seedViewerGrant,
  openPerTestHarness,
  setUpHarness,
  stubGenerator,
  stubHangingGenerator,
  trigger,
  countStartedRuns,
} from "./helpers";

setUpHarness();

const LEASE_SECONDS = 120;
const DELAY_BOUND_SECONDS = 30;
const EXHAUSTED_REASON = createI18n().t(
  "entryComment.failed.reason.attempts-exhausted",
);

async function readRecoveryJobs(): Promise<Record<string, unknown>[]> {
  return harness.raw(
    "select key, extract(epoch from (run_at - now()))::float8 as delay from graphile_worker.jobs where task_identifier = 'recover-generation' and locked_at is null",
  );
}

async function countAttempts(): Promise<number> {
  const rows = await harness.raw(
    "select count(*)::int as total from generation_attempt",
  );
  return Number(rows[0]?.["total"]);
}

const OTHER_RUN_ID = "00000000-0000-4000-8000-000000000000";

async function claimRowForOtherRun(): Promise<void> {
  await harness.raw(
    "update generation set status = 'running', run_id = $1, lease_expires_at = now() + interval '2 minutes'",
    [OTHER_RUN_ID],
  );
}

/** The brief is stored and a reviewer's checkpoint still owes a delta. */
async function storeBriefOwingDelta(): Promise<{
  pr: PullRequestRow;
  payload: unknown;
}> {
  const triggered = await trigger(HEAD_1);
  await makeTask()(triggered.payload);
  await createTenantRepository(harness.handle, ctx).checkpoints.upsertOnSubmit({
    pullRequestId: triggered.pr.id,
    reviewerId: makeReviewerId(100n),
    lastSubmittedSha: BASE,
    submittedAt: new Date(),
  });
  return triggered;
}

async function readQueuedGenerateJobs(): Promise<Record<string, unknown>[]> {
  return harness.raw(
    "select extract(epoch from (run_at - now()))::float8 as delay from graphile_worker.jobs where task_identifier = 'generate' and locked_at is null",
  );
}

/** The holder claimed and died: its lease has lapsed, its job stays locked. */
async function leaveDeadHolder(): Promise<void> {
  await harness.raw("update graphile_worker.jobs set locked_at = now()");
  await harness.raw(
    "update generation set lease_expires_at = now() - interval '1 second'",
  );
}

/** The first pull request read GitHub answers fails as a 502; later ones succeed. */
function failFirstPullRequestRead(github: FakeGitHub): void {
  const refusing = makeGitHub(HEAD_1);
  refusing.failOn("fetchPullRequest", FakeFailures.SERVER_ERROR);
  const bindLive = github.bindInstallationGitHub.bind(github);
  let reads = 0;
  github.bindInstallationGitHub = (installationId) => {
    const live = bindLive(installationId);
    const refused = refusing.bindInstallationGitHub(installationId);
    return {
      ...live,
      forRepo(repo) {
        const client = live.forRepo(repo);
        const refusedClient = refused.forRepo(repo);
        return {
          ...client,
          async fetchPullRequest(prNumber: number) {
            reads += 1;
            const answering = reads === 1 ? refusedClient : client;
            return answering.fetchPullRequest(prNumber);
          },
        };
      },
    };
  };
}

/** A holder posted its generating Entry, claimed the row and died. */
async function leaveDeadHolderWithEntry(
  github: FakeGitHub,
): Promise<{ pr: PullRequestRow; payload: unknown }> {
  const triggered = await trigger(HEAD_1);
  const failing = stubGenerator();
  failing.failNextWith = makeConnectionError();
  await expect(
    makeTask({ github, generator: failing })(triggered.payload),
  ).rejects.toThrow("Connection error");
  await claimRowForOtherRun();
  await leaveDeadHolder();
  return triggered;
}

/** The warn lines that end a lapsed claim `failed`. */
function readEndedClaimMessages(
  lines: ReadonlyArray<Record<string, unknown>>,
): string[] {
  const messages = lines.map((line) => String(line["msg"]));
  return messages.filter((message) =>
    message.endsWith("the lapsed claim ends failed"),
  );
}
/** A recovery attempt takes the dead holder's claim over, then a shutdown releases it. */
async function releaseTakeoverOnShutdown(
  github: FakeGitHub,
  payload: unknown,
): Promise<void> {
  const shutdown = new AbortController();
  const generator = stubHangingGenerator(async () => shutdown.abort());
  await expect(
    makeRecoveryTask({ github, generator })(payload, {
      job: FIRST_ATTEMPT,
      abortSignal: shutdown.signal,
    }),
  ).rejects.toThrow("aborted");
}

describe("generate task, claim recovery", () => {
  it("a claim queues one recovery job per head for after the lease", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    const failing = stubGenerator();
    failing.failNextWith = makeConnectionError();
    await expect(makeTask({ generator: failing })(payload)).rejects.toThrow(
      "Connection error",
    );

    await makeTask()(payload);

    const jobs = await readRecoveryJobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.["key"]).toBe(`recover-generation:${pr.id}:${HEAD_1}`);
    const delay = Number(jobs[0]?.["delay"]);
    expect(delay).toBeGreaterThan(LEASE_SECONDS);
    expect(delay).toBeLessThan(LEASE_SECONDS + DELAY_BOUND_SECONDS);
  });

  it("a lapsed claim is taken over and the dead job later does nothing", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    const projection = createGenerationProjection(harness.handle, ctx);
    await claimTestRun(projection, makeTarget(pr, HEAD_1));
    await leaveDeadHolder();
    const generator = stubGenerator();

    await makeRecoveryTask({ generator })(payload, { job: FIRST_ATTEMPT });

    expect(generator.calls).toEqual(["brief"]);
    const row = await projection.get(makeTarget(pr, HEAD_1));
    expect(row?.status).toBe(GenerationStatuses.SUCCEEDED);
    expect(row?.runId).toBeNull();
    expect(await countAttempts()).toBe(2);
    const successors = await readRecoveryJobs();
    expect(successors).toHaveLength(1);
    expect(Number(successors[0]?.["delay"])).toBeGreaterThan(LEASE_SECONDS);

    const original = stubGenerator();
    await makeTask({ generator: original })(payload);
    expect(original.calls).toEqual([]);
    expect(await countAttempts()).toBe(2);
    expect(await projection.get(makeTarget(pr, HEAD_1))).toEqual(row);
  });

  it("a live holder is not stolen and recovery moves after its lease", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    const projection = createGenerationProjection(harness.handle, ctx);
    const holder = await claimTestRun(projection, makeTarget(pr, HEAD_1));
    const generator = stubGenerator();

    await makeRecoveryTask({ generator })(payload, { job: FIRST_ATTEMPT });

    expect(generator.calls).toEqual([]);
    const row = await projection.get(makeTarget(pr, HEAD_1));
    expect(row?.runId).toBe(holder);
    expect(row?.status).toBe(GenerationStatuses.RUNNING);
    expect(await countAttempts()).toBe(1);
    const jobs = await readRecoveryJobs();
    expect(jobs).toHaveLength(1);
    expect(Number(jobs[0]?.["delay"])).toBeGreaterThan(LEASE_SECONDS);
  });

  it("a finished run leaves the recovery job a no-op without reads", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    await makeTask()(payload);
    const projection = createGenerationProjection(harness.handle, ctx);
    const target = makeTarget(pr, HEAD_1);
    const before = await projection.get(target);
    const github = makeGitHub(HEAD_1);
    let opened = 0;
    github.bindInstallationGitHub = () => {
      opened += 1;
      throw new Error("the recovery job must not open a source");
    };
    const generator = stubGenerator();

    await makeRecoveryTask({ generator, github })(payload, {
      job: FIRST_ATTEMPT,
    });

    expect(opened).toBe(0);
    expect(generator.calls).toEqual([]);
    expect(await projection.get(target)).toEqual(before);
    expect(await countAttempts()).toBe(1);
  });

  it("a retry of a failed takeover runs the head again", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    const projection = createGenerationProjection(harness.handle, ctx);
    await claimTestRun(projection, makeTarget(pr, HEAD_1));
    await leaveDeadHolder();
    const failing = stubGenerator();
    failing.failNextWith = makeConnectionError();
    await expect(
      makeRecoveryTask({ generator: failing })(payload, { job: FIRST_ATTEMPT }),
    ).rejects.toThrow("Connection error");
    const generator = stubGenerator();

    await makeRecoveryTask({ generator })(payload, { job: SECOND_ATTEMPT });

    expect(generator.calls).toEqual(["brief"]);
    const row = await projection.get(makeTarget(pr, HEAD_1));
    expect(row?.status).toBe(GenerationStatuses.SUCCEEDED);
  });

  it("a retry beside a live holder over a stored brief waits, unpaid", async () => {
    const { pr, payload } = await storeBriefOwingDelta();
    await claimRowForOtherRun();
    const generator = stubGenerator();

    await makeRecoveryTask({ generator })(payload, { job: SECOND_ATTEMPT });

    expect(generator.calls).toEqual([]);
    expect(await countAttempts()).toBe(1);
    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.runId).toBe(OTHER_RUN_ID);
    const jobs = await readRecoveryJobs();
    expect(jobs).toHaveLength(1);
    expect(Number(jobs[0]?.["delay"])).toBeGreaterThan(LEASE_SECONDS);
  });

  it("a stored-brief run yields to a live claim and pays nothing", async () => {
    const { pr, payload } = await storeBriefOwingDelta();
    await claimRowForOtherRun();
    await harness.raw("update graphile_worker.jobs set locked_at = now()");
    const generator = stubGenerator();

    await makeTask({ generator })(payload);

    expect(generator.calls).toEqual([]);
    expect(await countAttempts()).toBe(1);
    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.RUNNING);
    expect(row?.runId).toBe(OTHER_RUN_ID);
    const queued = await readQueuedGenerateJobs();
    expect(queued).toHaveLength(1);
    expect(Number(queued[0]?.["delay"])).toBeGreaterThan(LEASE_SECONDS);
  });

  it("a takeover over a stored brief claims the row and pays once", async () => {
    const { pr, payload } = await storeBriefOwingDelta();
    await claimRowForOtherRun();
    await leaveDeadHolder();
    const generator = stubGenerator();
    const { logger, readLines } = captureLogger();

    await makeRecoveryTask({ generator, log: logger })(payload, {
      job: FIRST_ATTEMPT,
    });

    expect(generator.calls).toEqual(["delta"]);
    expect(
      readLines().some((line) =>
        String(line["msg"]).includes("made no provider call"),
      ),
    ).toBe(false);
    expect(await countAttempts()).toBe(2);
    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.SUCCEEDED);
    expect(row?.runId).toBeNull();
    expect(row?.claims).toBe(2);
  });

  it("a head whose attempts are spent ends failed with no new spend", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    await claimRowForOtherRun();
    await harness.raw("update generation set claims = 3");
    await leaveDeadHolder();
    const generator = stubGenerator();
    const { logger, readLines } = captureLogger();

    await makeRecoveryTask({ generator, log: logger })(payload, {
      job: FIRST_ATTEMPT,
    });

    expect(generator.calls).toEqual([]);
    expect(await countAttempts()).toBe(0);
    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.FAILED);
    expect(row?.errorCode).toBe(GenerationFailureCodes.ATTEMPTS_EXHAUSTED);
    expect(row?.errorParams).toBeNull();
    expect(row?.runId).toBeNull();
    expect(await readRecoveryJobs()).toEqual([]);
    const exhausted = readLines().find(
      (line) => line["evt"] === "job.retries.exhausted",
    );
    expect(exhausted?.["level"]).toBe("error");
    expect(exhausted?.["attempt"]).toBe(3);
    expect(exhausted?.["maxAttempts"]).toBe(3);
  });

  it("a takeover with nothing owed gives its unit back and warns", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    await makeTask()(payload);
    await claimRowForOtherRun();
    await leaveDeadHolder();
    const generator = stubGenerator();
    const { logger, readLines } = captureLogger();

    await makeRecoveryTask({ generator, log: logger })(payload, {
      job: FIRST_ATTEMPT,
    });

    expect(generator.calls).toEqual([]);
    expect(await countAttempts()).toBe(2);
    expect(await countStartedRuns()).toBe(1);
    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.SUCCEEDED);
    expect(row?.claims).toBe(2);
    const warned = readLines().filter((line) =>
      String(line["msg"]).includes("made no provider call"),
    );
    expect(warned).toHaveLength(1);
    expect(warned[0]?.["level"]).toBe("warn");
    expect(warned[0]?.["attempt"]).toBe(2);
    expect(warned[0]?.["maxAttempts"]).toBe(3);
  });

  it("a failed claim check reports job.fail and leaves the row", async () => {
    await openPerTestHarness();
    const { pr, payload } = await trigger(HEAD_1);
    await claimRowForOtherRun();
    const projection = createGenerationProjection(harness.handle, ctx);
    const target = makeTarget(pr, HEAD_1);
    const before = await projection.get(target);
    // The reschedule past the live lease reaches a queue that is gone.
    await harness.raw("alter schema graphile_worker rename to queue_offline");
    const { logger, readLines } = captureLogger();

    await expect(
      makeRecoveryTask({ log: logger })(payload, { job: FIRST_ATTEMPT }),
    ).rejects.toThrow(/graphile_worker/);

    expect(readLines().map((line) => line["evt"])).toContain("job.fail");
    expect(await projection.get(target)).toEqual(before);
  });

  it("a run over a lapsed claim and the recovery pay one delta", async () => {
    const { payload } = await storeBriefOwingDelta();
    await claimRowForOtherRun();
    await leaveDeadHolder();
    const inner = stubGenerator();
    let enterCall: () => void = () => {};
    const entered = new Promise<void>((resolve) => {
      enterCall = resolve;
    });
    let releaseCall: () => void = () => {};
    const released = new Promise<void>((resolve) => {
      releaseCall = resolve;
    });
    const parked: Generator = {
      async generate<S extends z.ZodType>(
        req: GenerateRequest<S>,
      ): Promise<z.infer<S>> {
        enterCall();
        await released;
        return inner.generate(req);
      },
      origin: (effort: Effort) => inner.origin(effort),
    };
    const regularRun = makeTask({ generator: parked })(payload);
    await entered;

    const recovery = stubGenerator();
    await makeRecoveryTask({ generator: recovery })(payload, {
      job: FIRST_ATTEMPT,
    });
    releaseCall();
    await regularRun;

    expect(inner.calls).toEqual(["delta"]);
    expect(recovery.calls).toEqual([]);
    expect(await countAttempts()).toBe(2);
  });

  it("a last attempt failing before its claim ends the row failed", async () => {
    const github = makeGitHub(HEAD_1);
    const { pr, payload } = await leaveDeadHolderWithEntry(github);
    const [generating] = readLiveBodies(github);
    expect(generating).toContain("Brief is generating for this push");
    failFirstPullRequestRead(github);
    const { logger, readLines } = captureLogger();

    await expect(
      makeRecoveryTask({ github, log: logger })(payload, { job: LAST_ATTEMPT }),
    ).rejects.toThrow("502");

    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.FAILED);
    expect(row?.errorCode).toBe(GenerationFailureCodes.ATTEMPTS_EXHAUSTED);
    expect(row?.runId).toBeNull();
    const ended = readEndedClaimMessages(readLines());
    expect(ended).toEqual([
      "generate: recovery attempts spent, the lapsed claim ends failed",
    ]);
    const [body] = readLiveBodies(github);
    expect(readLiveBodies(github)).toHaveLength(1);
    expect(body).toContain(EXHAUSTED_REASON);
  });

  it("an earlier attempt failing before its claim leaves the row", async () => {
    const github = makeGitHub(HEAD_1);
    const { pr, payload } = await leaveDeadHolderWithEntry(github);
    const before = readLiveBodies(github);
    failFirstPullRequestRead(github);

    await expect(
      makeRecoveryTask({ github })(payload, { job: FIRST_ATTEMPT }),
    ).rejects.toThrow("502");

    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.RUNNING);
    expect(row?.runId).toBe(OTHER_RUN_ID);
    expect(readLiveBodies(github)).toEqual(before);
  });

  it("a last attempt beside a live lease leaves the holder's row", async () => {
    await openPerTestHarness();
    const { pr, payload } = await trigger(HEAD_1);
    await claimRowForOtherRun();
    const projection = createGenerationProjection(harness.handle, ctx);
    const target = makeTarget(pr, HEAD_1);
    const before = await projection.get(target);
    await harness.raw("alter schema graphile_worker rename to queue_offline");
    const github = makeGitHub(HEAD_1);

    await expect(
      makeRecoveryTask({ github })(payload, { job: LAST_ATTEMPT }),
    ).rejects.toThrow(/graphile_worker/);

    expect(await projection.get(target)).toEqual(before);
    expect(listCommentCalls(github)).toEqual([]);
  });

  it("a last attempt over a finished row leaves it finished", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    const github = makeGitHub(HEAD_1);
    await makeTask({ github })(payload);
    const projection = createGenerationProjection(harness.handle, ctx);
    const target = makeTarget(pr, HEAD_1);
    const before = await projection.get(target);
    const bodies = readLiveBodies(github);
    failFirstPullRequestRead(github);

    await expect(
      makeRecoveryTask({ github })(payload, { job: LAST_ATTEMPT }),
    ).resolves.toBeUndefined();

    expect(await projection.get(target)).toEqual(before);
    expect(readLiveBodies(github)).toEqual(bodies);
  });

  it("an exhausted url-box recovery ends failed without a GitHub write", async () => {
    const ownerCtx = parseScopeContext({ ownerUserId: 555 });
    const grantId = await seedViewerGrant();
    const pr = await createTenantRepository(
      harness.handle,
      ownerCtx,
    ).pullRequests.upsert({
      repoId: makeRepoId(7n),
      prNumber: 7,
      repoSlug: "acme/widget",
      state: PrStates.OPEN,
    });
    const projection = createGenerationProjection(harness.handle, ownerCtx);
    await projection.upsertPending(makeTarget(pr, HEAD_1));
    await claimRowForOtherRun();
    await harness.raw(
      "update generation set lease_expires_at = now() - interval '1 second'",
    );
    const github = makeGitHub(HEAD_1);
    github.failOn("fetchPullRequest", FakeFailures.SERVER_ERROR);
    const payload = {
      owner_user_id: "555",
      grant_id: String(grantId),
      pull_request_id: String(pr.id),
      head_sha: HEAD_1,
    };

    await expect(
      makeRecoveryTask({ github })(payload, { job: LAST_ATTEMPT }),
    ).rejects.toThrow("502");

    const row = await projection.get(makeTarget(pr, HEAD_1));
    expect(row?.status).toBe(GenerationStatuses.FAILED);
    expect(row?.errorCode).toBe(GenerationFailureCodes.ATTEMPTS_EXHAUSTED);
    expect(listCommentCalls(github)).toEqual([]);
  });

  it("a last attempt after its own failed takeover posts that failure", async () => {
    const github = makeGitHub(HEAD_1);
    const { pr, payload } = await leaveDeadHolderWithEntry(github);
    const failing = stubGenerator();
    failing.failNextWith = makeConnectionError();
    await expect(
      makeRecoveryTask({ github, generator: failing })(payload, {
        job: SECOND_ATTEMPT,
      }),
    ).rejects.toThrow("Connection error");
    const [generating] = readLiveBodies(github);
    expect(generating).toContain("Brief is generating for this push");
    failFirstPullRequestRead(github);

    await expect(
      makeRecoveryTask({ github })(payload, { job: LAST_ATTEMPT }),
    ).rejects.toThrow("502");

    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.FAILED);
    expect(row?.errorCode).toBe(GenerationFailureCodes.PROVIDER_UNAVAILABLE);
    const [body] = readLiveBodies(github);
    expect(readLiveBodies(github)).toHaveLength(1);
    expect(body).toContain("The model provider could not be reached.");
  });

  it("an exhausted older head leaves the newer head's Entry", async () => {
    const github = makeGitHub(HEAD_1);
    const first = await leaveDeadHolderWithEntry(github);
    github.updatePullRequest(PR_REF, { headSha: HEAD_2 });
    const second = await trigger(HEAD_2);
    const failing = stubGenerator();
    failing.failNextWith = makeConnectionError();
    await expect(
      makeTask({ github, generator: failing })(second.payload),
    ).rejects.toThrow("Connection error");
    await harness.raw(
      "update generation set status = 'running', run_id = $1, lease_expires_at = now() - interval '1 second' where head_sha = $2",
      [OTHER_RUN_ID, HEAD_1],
    );
    const newer = readLiveBodies(github);
    expect(newer).toHaveLength(1);
    expect(newer[0]).toContain("`bbbbbbb`");
    failFirstPullRequestRead(github);

    await expect(
      makeRecoveryTask({ github })(first.payload, { job: LAST_ATTEMPT }),
    ).rejects.toThrow("502");

    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(first.pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.FAILED);
    expect(readLiveBodies(github)).toEqual(newer);
  });

  it("a permanent failure before the claim keeps its own code", async () => {
    const github = makeGitHub(HEAD_1);
    const { pr, payload } = await leaveDeadHolderWithEntry(github);
    github.failOn("fetchPullRequest", FakeFailures.NOT_FOUND);
    const { logger, readLines } = captureLogger();

    await makeRecoveryTask({ github, log: logger })(payload, {
      job: FIRST_ATTEMPT,
    });

    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.FAILED);
    expect(row?.errorCode).toBe(GenerationFailureCodes.GITHUB_ACCESS);
    expect(row?.runId).toBeNull();
    const ended = readEndedClaimMessages(readLines());
    expect(ended).toEqual([
      "generate: recovery failed for good, the lapsed claim ends failed",
    ]);
    const [body] = readLiveBodies(github);
    expect(readLiveBodies(github)).toHaveLength(1);
    expect(body).not.toContain(EXHAUSTED_REASON);
    expect(body).toContain("generation failed");
  });

  it("a moved head before the claim ends the lapsed claim superseded", async () => {
    const github = makeGitHub(HEAD_1);
    const { pr, payload } = await leaveDeadHolderWithEntry(github);
    github.updatePullRequest(PR_REF, { headSha: HEAD_2 });

    await makeRecoveryTask({ github })(payload, { job: FIRST_ATTEMPT });

    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.SUPERSEDED);
    expect(row?.runId).toBeNull();
  });

  it("a last attempt over the row its shutdown released ends it failed", async () => {
    const github = makeGitHub(HEAD_1);
    const { pr, payload } = await leaveDeadHolderWithEntry(github);
    await releaseTakeoverOnShutdown(github, payload);
    const projection = createGenerationProjection(harness.handle, ctx);
    const released = await projection.get(makeTarget(pr, HEAD_1));
    expect(released?.status).toBe(GenerationStatuses.PENDING);
    expect(released?.runId).toBeNull();
    failFirstPullRequestRead(github);

    await expect(
      makeRecoveryTask({ github })(payload, { job: LAST_ATTEMPT }),
    ).rejects.toThrow("502");

    const row = await projection.get(makeTarget(pr, HEAD_1));
    expect(row?.status).toBe(GenerationStatuses.FAILED);
    expect(row?.errorCode).toBe(GenerationFailureCodes.ATTEMPTS_EXHAUSTED);
    const [body] = readLiveBodies(github);
    expect(readLiveBodies(github)).toHaveLength(1);
    expect(body).toContain(EXHAUSTED_REASON);
  });

  it("a last attempt leaves a pending row a trigger projected since", async () => {
    const github = makeGitHub(HEAD_1);
    const { pr, payload } = await leaveDeadHolderWithEntry(github);
    await releaseTakeoverOnShutdown(github, payload);
    await trigger(HEAD_1);
    const [generating] = readLiveBodies(github);
    failFirstPullRequestRead(github);

    await expect(
      makeRecoveryTask({ github })(payload, { job: LAST_ATTEMPT }),
    ).resolves.toBeUndefined();

    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.PENDING);
    expect(readLiveBodies(github)).toEqual([generating]);
  });

  it("a takeover that dies is taken over by the job its claim queued", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    const projection = createGenerationProjection(harness.handle, ctx);
    await claimTestRun(projection, makeTarget(pr, HEAD_1));
    await leaveDeadHolder();
    const killed = new AbortController();
    let calledBack: () => void = () => {};
    const generating = new Promise<void>((resolve) => {
      calledBack = resolve;
    });
    const dying = makeRecoveryTask({
      generator: stubHangingGenerator(async () => calledBack()),
    })(payload, { job: FIRST_ATTEMPT, abortSignal: killed.signal });
    await generating;

    const successors = await readRecoveryJobs();
    expect(successors).toHaveLength(1);
    expect(Number(successors[0]?.["delay"])).toBeGreaterThan(LEASE_SECONDS);
    await leaveDeadHolder();
    const generator = stubGenerator();
    await makeRecoveryTask({ generator })(payload, { job: FIRST_ATTEMPT });

    expect(generator.calls).toEqual(["brief"]);
    const row = await projection.get(makeTarget(pr, HEAD_1));
    expect(row?.status).toBe(GenerationStatuses.SUCCEEDED);
    killed.abort();
    await expect(dying).rejects.toThrow("aborted");
    const handedBack = await projection.get(makeTarget(pr, HEAD_1));
    expect(handedBack?.status).toBe(GenerationStatuses.SUCCEEDED);
  });

  it("a takeover's shutdown hands the row to the next recovery job", async () => {
    const github = makeGitHub(HEAD_1);
    const { pr, payload } = await leaveDeadHolderWithEntry(github);
    await releaseTakeoverOnShutdown(github, payload);
    const generator = stubGenerator();

    await makeRecoveryTask({ github, generator })(payload, {
      job: FIRST_ATTEMPT,
    });

    expect(generator.calls).toEqual(["brief"]);
    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.SUCCEEDED);
    expect(row?.awaitsRecovery).toBe(false);
  });

  it("a takeover's transient failure posts nothing and its successor reruns", async () => {
    const github = makeGitHub(HEAD_1);
    const { pr, payload } = await leaveDeadHolderWithEntry(github);
    const failing = stubGenerator();
    failing.failNextWith = makeConnectionError();
    await expect(
      makeRecoveryTask({ github, generator: failing })(payload, {
        job: LAST_ATTEMPT,
      }),
    ).rejects.toThrow("Connection error");
    const projection = createGenerationProjection(harness.handle, ctx);
    const failed = await projection.get(makeTarget(pr, HEAD_1));
    expect(failed?.awaitsRecovery).toBe(true);
    const [body] = readLiveBodies(github);
    expect(body).toContain("Brief is generating for this push");
    const generator = stubGenerator();

    await makeRecoveryTask({ github, generator })(payload, {
      job: FIRST_ATTEMPT,
    });

    expect(generator.calls).toEqual(["brief"]);
    const row = await projection.get(makeTarget(pr, HEAD_1));
    expect(row?.status).toBe(GenerationStatuses.SUCCEEDED);
  });

  it("a recovery retry leaves a cannot-help failure a regular run ended", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    await harness.raw(
      "update generation set status = 'failed', error_code = $1, claims = 1",
      [GenerationFailureCodes.PROVIDER_REFUSAL],
    );
    const generator = stubGenerator();

    await makeRecoveryTask({ generator })(payload, { job: SECOND_ATTEMPT });

    expect(generator.calls).toEqual([]);
    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.errorCode).toBe(GenerationFailureCodes.PROVIDER_REFUSAL);
  });

  it("a last attempt leaves the row a regular run's shutdown released", async () => {
    const github = makeGitHub(HEAD_1);
    const { pr, payload } = await trigger(HEAD_1);
    const shutdown = new AbortController();
    await expect(
      makeTask({
        github,
        generator: stubHangingGenerator(async () => shutdown.abort()),
      })(payload, { job: FIRST_ATTEMPT, abortSignal: shutdown.signal }),
    ).rejects.toThrow("aborted");
    failFirstPullRequestRead(github);

    await makeRecoveryTask({ github })(payload, { job: LAST_ATTEMPT });

    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.PENDING);
    expect(row?.claims).toBe(1);
  });

  it("a moved head over the row its shutdown released ends it superseded", async () => {
    const github = makeGitHub(HEAD_1);
    const { pr, payload } = await leaveDeadHolderWithEntry(github);
    await releaseTakeoverOnShutdown(github, payload);
    github.updatePullRequest(PR_REF, { headSha: HEAD_2 });

    await makeRecoveryTask({ github })(payload, { job: SECOND_ATTEMPT });

    const row = await createGenerationProjection(harness.handle, ctx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.SUPERSEDED);
    expect(row?.runId).toBeNull();
  });
});
