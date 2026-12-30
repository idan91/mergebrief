// A head trigger conditions hold: the worker's hold, a re-trigger keeping
// it, the claim releasing it, and a Generate click winning against a hold.
import { describe, expect, it } from "vitest";
import {
  ClaimOutcomes,
  createGenerationProjection,
  createIngestRoutines,
  GenerationErrorCodes,
  isGrantRowId,
  isReviewerId,
  MAX_GENERATION_ATTEMPTS,
  isRepoId,
  parseScopeContext,
  parseTenantContext,
  parseUnmetConditions,
  TriggerOnDemandOutcomes,
  type PullRequestRowId,
  type RecheckHeadsAtShaInput,
  type RepoId,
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
import { STATUS_CHECK_RECHECK_DELAY_SECONDS } from "../src/stores/ingest";
import {
  GenerationFailureCodes,
  GenerationStatuses,
  PrStates,
  type ReviewBot,
  type UnmetCondition,
  type UnmetPlainCondition,
} from "types";
import {
  GATE_CTX,
  GATE_HEAD_SHA,
  GATE_REPO_ID,
  GATE_REVIEWER,
  brandWith,
  countQueuedJobs,
  makeBriefTarget,
  registerSharedPglite,
} from "./helpers";

const shared = registerSharedPglite();

function readStoredConditions(
  stored: string | null | undefined,
): readonly UnmetCondition[] | undefined {
  return parseUnmetConditions(stored ?? null)?.conditions;
}
const CAP_TEST_LEASE_MS = 120_000;
const STORED_NAME_LENGTH = 255;
const OVERLONG_NAME_LENGTH = 400;
const STORED_NAMES_COUNT = 100;
const OVERLONG_LIST_LENGTH = 150;

const UNMET: readonly UnmetCondition[] = [
  { kind: "ready-for-review", setBy: "instance" },
  {
    kind: "any",
    conditions: [
      { kind: "labels", setBy: "repo", labels: ["needs-brief"] },
      {
        kind: "size",
        setBy: "repo",
        measure: "changed-lines",
        side: "max",
        limit: 500,
        actual: 1284,
      },
    ],
  },
];

function trigger(requiresTriggerApproval = false) {
  return createIngestRoutines(shared.handle, GATE_CTX).triggerGeneration({
    pullRequest: { repoId: GATE_REPO_ID, prNumber: 7, state: PrStates.OPEN },
    headSha: GATE_HEAD_SHA,
    debounceSeconds: 0,
    requiresTriggerApproval,
  });
}

async function seedHeldHead() {
  const triggered = await trigger();
  const pullRequestId = triggered.pullRequest.id;
  const gen = createGenerationProjection(shared.handle, GATE_CTX);
  const target = makeBriefTarget(pullRequestId, GATE_HEAD_SHA);
  const held = await gen.markHeld(target, UNMET);
  expect(held.ok).toBe(true);
  return { pullRequestId, gen, target };
}

type SeededHeldHead = Awaited<ReturnType<typeof seedHeldHead>>;

const NEWER_HEAD_SHA = "b".repeat(40);

function clickGenerate(
  pullRequestId: Awaited<ReturnType<typeof seedHeldHead>>["pullRequestId"],
) {
  return createIngestRoutines(shared.handle, GATE_CTX).triggerOnDemand({
    pullRequestId,
    approverId: GATE_REVIEWER,
  });
}

describe("markHeld", () => {
  it("holds a pending head and stores its unmet conditions", async () => {
    const { gen, target } = await seedHeldHead();

    const row = await gen.get(target);
    expect(row?.status).toBe(GenerationStatuses.HELD);
    expect(readStoredConditions(row?.unmetConditions)).toEqual(UNMET);
  });

  it("rewrites the conditions of a head already held", async () => {
    const { gen, target } = await seedHeldHead();
    const fewer: readonly UnmetCondition[] = [{ kind: "never", setBy: "repo" }];

    const again = await gen.markHeld(target, fewer);

    expect(again.ok).toBe(true);
    const row = await gen.get(target);
    expect(readStoredConditions(row?.unmetConditions)).toEqual(fewer);
  });

  it("keeps a succeeded head", async () => {
    const triggered = await trigger();
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    const target = makeBriefTarget(triggered.pullRequest.id, GATE_HEAD_SHA);
    await succeedTestRun(gen, target);

    const held = await gen.markHeld(target, UNMET);

    expect(!held.ok && held.error.code).toBe(GenerationErrorCodes.STATUS_KEPT);
  });

  it("holds a head whose claimed attempt failed, with a fresh claim budget", async () => {
    const triggered = await trigger();
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    const target = makeBriefTarget(triggered.pullRequest.id, GATE_HEAD_SHA);
    await failTestRun(gen, target, {
      code: GenerationFailureCodes.PROVIDER_TIMEOUT,
    });

    const held = await gen.markHeld(target, UNMET);

    expect(held.ok).toBe(true);
    const row = await gen.get(target);
    expect(row?.status).toBe(GenerationStatuses.HELD);
    expect(row?.claims).toBe(0);
    expect(row?.errorCode).toBeNull();
  });

  it("keeps a head that failed in a way a rerun cannot help", async () => {
    const triggered = await trigger();
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    const target = makeBriefTarget(triggered.pullRequest.id, GATE_HEAD_SHA);
    await failTestRun(gen, target, {
      code: GenerationFailureCodes.OUTPUT_CUT,
    });

    const held = await gen.markHeld(target, UNMET);

    expect(held.ok).toBe(false);
    const row = await gen.get(target);
    expect(row?.status).toBe(GenerationStatuses.FAILED);
    expect(row?.errorCode).toBe(GenerationFailureCodes.OUTPUT_CUT);
  });

  it("holds a head a transient settings read left failed", async () => {
    const triggered = await trigger();
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    const target = makeBriefTarget(triggered.pullRequest.id, GATE_HEAD_SHA);
    await gen.markFailed(target, {
      code: GenerationFailureCodes.GITHUB_UNAVAILABLE,
    });

    const held = await gen.markHeld(target, UNMET);

    expect(held.ok).toBe(true);
    expect((await gen.get(target))?.status).toBe(GenerationStatuses.HELD);
  });

  it("cuts name lists and names past the stored bounds", async () => {
    const triggered = await trigger();
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    const target = makeBriefTarget(triggered.pullRequest.id, GATE_HEAD_SHA);
    const checks = Array.from(
      { length: OVERLONG_LIST_LENGTH },
      (_, index) => `check-${index}`,
    );
    const longName = "x".repeat(OVERLONG_NAME_LENGTH);
    const unmet: readonly UnmetCondition[] = [
      {
        kind: "ci",
        setBy: "repo",
        failed: [longName],
        running: checks,
        missing: [],
        permissionMissing: false,
      },
    ];

    const held = await gen.markHeld(target, unmet);

    expect(held.ok).toBe(true);
    const row = await gen.get(target);
    const [stored] = readStoredConditions(row?.unmetConditions) ?? [];
    expect(stored).toEqual({
      ...unmet[0],
      failed: ["x".repeat(STORED_NAME_LENGTH)],
      running: checks.slice(0, STORED_NAMES_COUNT),
    });
  });

  it("cuts names inside an any group's members", async () => {
    const triggered = await trigger();
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    const target = makeBriefTarget(triggered.pullRequest.id, GATE_HEAD_SHA);
    const labels = Array.from(
      { length: OVERLONG_LIST_LENGTH },
      (_, index) => `label-${index}`,
    );
    const longName = "y".repeat(OVERLONG_NAME_LENGTH);
    const unmet: readonly UnmetCondition[] = [
      {
        kind: "any",
        conditions: [
          { kind: "labels", setBy: "repo", labels },
          { kind: "title-keywords", setBy: "repo", keywords: [longName] },
        ],
      },
    ];

    const held = await gen.markHeld(target, unmet);

    expect(held.ok).toBe(true);
    const row = await gen.get(target);
    expect(readStoredConditions(row?.unmetConditions)).toEqual([
      {
        kind: "any",
        conditions: [
          {
            kind: "labels",
            setBy: "repo",
            labels: labels.slice(0, STORED_NAMES_COUNT),
          },
          {
            kind: "title-keywords",
            setBy: "repo",
            keywords: ["y".repeat(STORED_NAME_LENGTH)],
          },
        ],
      },
    ]);
  });

  it("stores an exclude list's items, cutting their names too", async () => {
    const triggered = await trigger();
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    const target = makeBriefTarget(triggered.pullRequest.id, GATE_HEAD_SHA);
    const longName = "z".repeat(OVERLONG_NAME_LENGTH);
    const cutName = "z".repeat(STORED_NAME_LENGTH);
    const unmet: readonly UnmetCondition[] = [
      { kind: "excluded-labels", setBy: "repo", labels: [longName] },
      { kind: "excluded-title-keywords", setBy: "repo", keywords: [longName] },
      {
        kind: "excluded-base-branch",
        setBy: "repo",
        base: longName,
        branches: [longName],
      },
      {
        kind: "excluded-paths",
        setBy: "repo",
        paths: [longName],
        include: [longName],
      },
    ];

    const held = await gen.markHeld(target, unmet);

    expect(held.ok).toBe(true);
    const row = await gen.get(target);
    expect(readStoredConditions(row?.unmetConditions)).toEqual([
      { kind: "excluded-labels", setBy: "repo", labels: [cutName] },
      { kind: "excluded-title-keywords", setBy: "repo", keywords: [cutName] },
      {
        kind: "excluded-base-branch",
        setBy: "repo",
        base: cutName,
        branches: [cutName],
      },
      {
        kind: "excluded-paths",
        setBy: "repo",
        paths: [cutName],
        include: [cutName],
      },
    ]);
  });

  it("cuts a base branch name past the stored bound", async () => {
    const triggered = await trigger();
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    const target = makeBriefTarget(triggered.pullRequest.id, GATE_HEAD_SHA);
    const unmet: readonly UnmetCondition[] = [
      {
        kind: "base-branches",
        setBy: "repo",
        base: "z".repeat(OVERLONG_NAME_LENGTH),
        branches: ["main"],
      },
    ];

    const held = await gen.markHeld(target, unmet);

    expect(held.ok).toBe(true);
    const row = await gen.get(target);
    const [stored] = readStoredConditions(row?.unmetConditions) ?? [];
    expect(stored).toEqual({
      ...unmet[0],
      base: "z".repeat(STORED_NAME_LENGTH),
    });
  });

  it("refuses a head a live run holds", async () => {
    const triggered = await trigger();
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    const target = makeBriefTarget(triggered.pullRequest.id, GATE_HEAD_SHA);
    await claimTestRun(gen, target);

    const held = await gen.markHeld(target, UNMET);

    expect(held.ok).toBe(false);
    expect((await gen.get(target))?.status).toBe(GenerationStatuses.RUNNING);
  });
});

describe("a held head between checks", () => {
  it("stays held with its conditions when the same head triggers again", async () => {
    const { gen, target } = await seedHeldHead();

    const again = await trigger();

    const row = await gen.get(target);
    expect(row?.status).toBe(GenerationStatuses.HELD);
    expect(readStoredConditions(row?.unmetConditions)).toEqual(UNMET);
    expect(again.queued).toBe(true);
    expect(await countQueuedJobs(shared)).toBe(1);
  });

  it("stays held and queues its job when a gated trigger names it", async () => {
    const { gen, target } = await seedHeldHead();

    const again = await trigger(true);

    const row = await gen.get(target);
    expect(row?.status).toBe(GenerationStatuses.HELD);
    expect(readStoredConditions(row?.unmetConditions)).toEqual(UNMET);
    expect(again.queued).toBe(true);
    expect(await countQueuedJobs(shared)).toBe(1);
  });

  it("is claimed by a run once its conditions pass, clearing them", async () => {
    const { gen, target } = await seedHeldHead();

    await claimTestRun(gen, target);

    const row = await gen.get(target);
    expect(row?.status).toBe(GenerationStatuses.RUNNING);
    expect(row?.unmetConditions).toBeNull();
  });

  it("ends capped at the day's cap, clearing its conditions", async () => {
    const { gen, pullRequestId, target } = await seedHeldHead();
    const spent = makeBriefTarget(pullRequestId, NEWER_HEAD_SHA);
    await gen.upsertPending(spent);
    await succeedTestRun(gen, spent);
    await setTestDailyCap(shared.handle, 1);

    const claimed = await gen.claimRun({
      settingsRevision: TEST_SETTINGS_REVISION,
      runModel: TEST_RUN_MODEL,
      target,
      leaseMs: CAP_TEST_LEASE_MS,
      from: new Date(0),
      to: new Date("2100-01-01T00:00:00.000Z"),
    });

    expect(claimed.ok && claimed.value.kind).toBe(ClaimOutcomes.CAPPED);
    const row = await gen.get(target);
    expect(row?.status).toBe(GenerationStatuses.CAPPED);
    expect(row?.unmetConditions).toBeNull();
  });
});

describe("unclaimed writes on a held head", () => {
  const marks = [
    [
      "markFailed",
      (gen: SeededHeldHead["gen"], target: SeededHeldHead["target"]) =>
        gen.markFailed(target, {
          code: GenerationFailureCodes.GITHUB_UNAVAILABLE,
        }),
    ],
    [
      "markSuperseded",
      (gen: SeededHeldHead["gen"], target: SeededHeldHead["target"]) =>
        gen.markSuperseded(target),
    ],
    [
      "markCapped",
      (gen: SeededHeldHead["gen"], target: SeededHeldHead["target"]) =>
        gen.markCapped(target),
    ],
  ] as const;

  it.each(marks)(
    "%s keeps the head held with its conditions",
    async (_markName, mark) => {
      const { gen, target } = await seedHeldHead();

      const marked = await mark(gen, target);

      expect(!marked.ok && marked.error.code).toBe(
        GenerationErrorCodes.STATUS_KEPT,
      );
      const row = await gen.get(target);
      expect(row?.status).toBe(GenerationStatuses.HELD);
      expect(readStoredConditions(row?.unmetConditions)).toEqual(UNMET);
    },
  );

  it("stays held when a newer head's run supersedes stale briefs", async () => {
    const { pullRequestId, gen, target } = await seedHeldHead();
    await createIngestRoutines(shared.handle, GATE_CTX).triggerGeneration({
      pullRequest: { repoId: GATE_REPO_ID, prNumber: 7, state: PrStates.OPEN },
      headSha: NEWER_HEAD_SHA,
      debounceSeconds: 0,
    });
    const pickedUpAt = await gen.readClock();

    const swept = await gen.supersedeStaleBriefs(
      pullRequestId,
      NEWER_HEAD_SHA,
      pickedUpAt,
    );

    expect(swept).toBe(0);
    const row = await gen.get(target);
    expect(row?.status).toBe(GenerationStatuses.HELD);
    expect(readStoredConditions(row?.unmetConditions)).toEqual(UNMET);
  });
});

describe("Generate on a held head", () => {
  it("releases the head to pending, stamped, and queues its job", async () => {
    const { pullRequestId, gen, target } = await seedHeldHead();

    const outcome = await clickGenerate(pullRequestId);

    expect(outcome).toBe(TriggerOnDemandOutcomes.QUEUED);
    const row = await gen.get(target);
    expect(row?.status).toBe(GenerationStatuses.PENDING);
    expect(row?.unmetConditions).toBeNull();
    expect(row?.generateRequestedAt).not.toBeNull();
  });

  it("wins against a hold the worker writes after the click", async () => {
    const { pullRequestId, gen, target } = await seedHeldHead();
    await clickGenerate(pullRequestId);

    const held = await gen.markHeld(target, UNMET);

    expect(!held.ok && held.error.code).toBe(GenerationErrorCodes.STATUS_KEPT);
    expect((await gen.get(target))?.status).toBe(GenerationStatuses.PENDING);
  });
});

describe("reading stored unmet conditions", () => {
  const ready = { kind: "ready-for-review", setBy: "repo" };
  const labels = { kind: "labels", setBy: "repo", labels: ["needs-brief"] };
  const unknown = { kind: "deploy-window", setBy: "repo", opens: "09:00" };

  it("keeps the readable items beside one of an unknown kind", () => {
    const stored = JSON.stringify([unknown, ready]);

    expect(parseUnmetConditions(stored)).toEqual({
      conditions: [ready],
      partial: true,
    });
  });

  it("keeps an any group's readable members and drops an unknown key", () => {
    const group = { kind: "any", conditions: [unknown, labels] };
    const stored = JSON.stringify([{ ...ready, addedLater: true }, group]);

    expect(parseUnmetConditions(stored)).toEqual({
      conditions: [ready, { kind: "any", conditions: [labels] }],
      partial: true,
    });
  });

  it("reads a list it knows whole as complete", () => {
    const stored = JSON.stringify([{ ...ready, addedLater: true }, labels]);

    expect(parseUnmetConditions(stored)).toEqual({
      conditions: [ready, labels],
      partial: false,
    });
  });

  it("reads no item and marks the list partial when none is readable", () => {
    const stored = JSON.stringify([unknown]);

    expect(parseUnmetConditions(stored)).toEqual({
      conditions: [],
      partial: true,
    });
  });

  it("reads nothing for a row with no stored conditions", () => {
    expect(parseUnmetConditions(null)).toBeUndefined();
  });
});

describe("recheckCurrentHead", () => {
  async function clearQueue() {
    await shared.harness.raw("delete from graphile_worker.jobs");
  }

  function recheck(
    pullRequestId: Awaited<ReturnType<typeof seedHeldHead>>["pullRequestId"],
  ) {
    return createIngestRoutines(shared.handle, GATE_CTX).recheckCurrentHead({
      pullRequestId,
    });
  }

  it("queues a held head's job and leaves the row held", async () => {
    const { pullRequestId, gen, target } = await seedHeldHead();
    await clearQueue();

    const outcome = await recheck(pullRequestId);

    expect(outcome).toEqual({ queued: true });
    expect(await countQueuedJobs(shared)).toBe(1);
    expect((await gen.get(target))?.status).toBe(GenerationStatuses.HELD);
  });

  it("collapses a burst of label edits into one job that still waits", async () => {
    const { pullRequestId } = await seedHeldHead();
    await clearQueue();

    const first = await recheck(pullRequestId);
    const second = await recheck(pullRequestId);

    expect([first.queued, second.queued]).toEqual([true, false]);
    const jobs = await shared.harness.raw(
      "select run_at > created_at as waits from graphile_worker.jobs",
    );
    expect(jobs).toEqual([{ waits: true }]);
  });

  it("queues a fresh job beside a pending head's job a check has locked", async () => {
    const triggered = await trigger();
    await shared.harness.raw(
      "update graphile_worker.jobs set locked_at = now()",
    );

    const outcome = await recheck(triggered.pullRequest.id);

    expect(outcome).toEqual({ queued: true });
    const keys = await shared.harness.raw(
      "select key from graphile_worker.jobs order by id",
    );
    expect(keys.map((job) => job["key"])).toEqual([
      null,
      `generate:${triggered.pullRequest.id}`,
    ]);
  });

  it("keeps a pending head's waiting job as it is", async () => {
    const triggered = await trigger();
    const readRunAt = () =>
      shared.harness.raw("select id, run_at from graphile_worker.jobs");
    const before = await readRunAt();

    await recheck(triggered.pullRequest.id);

    expect(await readRunAt()).toEqual(before);
  });

  it("keeps a waiting generate-large job's task and run_at", async () => {
    const { pullRequestId } = await seedHeldHead();
    await shared.harness.raw(
      "update graphile_worker.jobs set task_identifier = 'generate-large', run_at = now() + interval '1 hour'",
    );
    const readJobs = () =>
      shared.harness.raw(
        "select id, task_identifier, run_at from graphile_worker.jobs",
      );
    const before = await readJobs();

    const outcome = await recheck(pullRequestId);

    expect(outcome).toEqual({ queued: false });
    expect(await readJobs()).toEqual(before);
  });

  it("queues a fresh job beside a failed head's job a retry has locked", async () => {
    const triggered = await trigger();
    const pullRequestId = triggered.pullRequest.id;
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    await failTestRun(gen, makeBriefTarget(pullRequestId, GATE_HEAD_SHA), {
      code: GenerationFailureCodes.PROVIDER_TIMEOUT,
    });
    await shared.harness.raw(
      "update graphile_worker.jobs set locked_at = now()",
    );

    const outcome = await recheck(pullRequestId);

    expect(outcome).toEqual({ queued: true });
    expect(await countQueuedJobs(shared)).toBe(2);
  });

  it.each([
    GenerationFailureCodes.GITHUB_ACCESS,
    GenerationFailureCodes.OUTPUT_CUT,
    GenerationFailureCodes.ATTEMPTS_EXHAUSTED,
  ] as const)("leaves a final %s failure's locked job alone", async (code) => {
    const triggered = await trigger();
    const pullRequestId = triggered.pullRequest.id;
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    await failTestRun(gen, makeBriefTarget(pullRequestId, GATE_HEAD_SHA), {
      code,
    });
    await shared.harness.raw(
      "update graphile_worker.jobs set locked_at = now()",
    );

    const outcome = await recheck(pullRequestId);

    expect(outcome).toEqual({ queued: false });
    expect(await countQueuedJobs(shared)).toBe(1);
  });

  it("leaves a transient failure's locked job alone once claims ran out", async () => {
    const triggered = await trigger();
    const pullRequestId = triggered.pullRequest.id;
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    await failTestRun(gen, makeBriefTarget(pullRequestId, GATE_HEAD_SHA), {
      code: GenerationFailureCodes.PROVIDER_TIMEOUT,
    });
    await shared.harness.raw(
      `update generation set claims = ${MAX_GENERATION_ATTEMPTS}`,
    );
    await shared.harness.raw(
      "update graphile_worker.jobs set locked_at = now()",
    );

    const outcome = await recheck(pullRequestId);

    expect(outcome).toEqual({ queued: false });
    expect(await countQueuedJobs(shared)).toBe(1);
  });

  it("queues nothing once the pull request is closed", async () => {
    const { pullRequestId, gen, target } = await seedHeldHead();
    await clearQueue();
    await shared.harness.raw("update pull_request set state = 'closed'");

    const outcome = await recheck(pullRequestId);

    expect(outcome).toEqual({ queued: false });
    expect(await countQueuedJobs(shared)).toBe(0);
    expect((await gen.get(target))?.status).toBe(GenerationStatuses.HELD);
  });

  it("queues nothing under an owner scope", async () => {
    const ownerCtx = { ownerUserId: brandWith(isReviewerId, 555n) };
    const ingest = createIngestRoutines(shared.handle, ownerCtx);
    const recorded = await ingest.recordState({
      repoId: GATE_REPO_ID,
      prNumber: 9,
      state: PrStates.OPEN,
    });
    const pullRequestId = recorded.pullRequest.id;
    await createGenerationProjection(shared.handle, ownerCtx).upsertPending(
      makeBriefTarget(pullRequestId, GATE_HEAD_SHA),
    );
    await ingest.requeueGenerateJob({
      pullRequestId,
      headSha: GATE_HEAD_SHA,
      grantId: brandWith(isGrantRowId, 9n),
      delaySeconds: 0,
    });
    await shared.harness.raw(
      "update graphile_worker.jobs set locked_at = now()",
    );

    const outcome = await ingest.recheckCurrentHead({ pullRequestId });

    expect(outcome).toEqual({ queued: false });
    expect(await countQueuedJobs(shared)).toBe(1);
  });

  it("leaves a pending head with no job alone", async () => {
    const triggered = await trigger();
    await clearQueue();

    const outcome = await recheck(triggered.pullRequest.id);

    expect(outcome).toEqual({ queued: false });
    expect(await countQueuedJobs(shared)).toBe(0);
  });

  it("leaves a pending head's unlocked waiting job unqueued", async () => {
    const triggered = await trigger();

    const outcome = await recheck(triggered.pullRequest.id);

    expect(outcome).toEqual({ queued: false });
    expect(await countQueuedJobs(shared)).toBe(1);
  });

  it.each([
    ["with no job", true],
    ["with an unlocked waiting job", false],
  ])("leaves a failed head %s alone", async (_case, emptyQueue) => {
    const triggered = await trigger();
    const pullRequestId = triggered.pullRequest.id;
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    await failTestRun(gen, makeBriefTarget(pullRequestId, GATE_HEAD_SHA), {
      code: GenerationFailureCodes.PROVIDER_TIMEOUT,
    });
    if (emptyQueue) {
      await clearQueue();
    }
    const before = await countQueuedJobs(shared);

    const outcome = await recheck(pullRequestId);

    expect(outcome).toEqual({ queued: false });
    expect(await countQueuedJobs(shared)).toBe(before);
  });

  it("queues nothing for a head a run has claimed", async () => {
    const triggered = await trigger();
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    await claimTestRun(
      gen,
      makeBriefTarget(triggered.pullRequest.id, GATE_HEAD_SHA),
    );
    await clearQueue();

    const outcome = await recheck(triggered.pullRequest.id);

    expect(outcome).toEqual({ queued: false });
    expect(await countQueuedJobs(shared)).toBe(0);
  });
});

describe("a claim on a failure a rerun cannot help", () => {
  it("is refused and writes nothing", async () => {
    const triggered = await trigger();
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    const target = makeBriefTarget(triggered.pullRequest.id, GATE_HEAD_SHA);
    await failTestRun(gen, target, {
      code: GenerationFailureCodes.OUTPUT_SECRET,
    });
    const before = await gen.get(target);

    const claiming = claimTestRun(gen, target);

    await expect(claiming).rejects.toThrow(ClaimOutcomes.HOPELESS);
    expect(await gen.get(target)).toEqual(before);
  });

  it("goes through once a trigger projects the head again", async () => {
    const triggered = await trigger();
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    const target = makeBriefTarget(triggered.pullRequest.id, GATE_HEAD_SHA);
    await failTestRun(gen, target, {
      code: GenerationFailureCodes.OUTPUT_CUT,
    });
    await trigger();

    const runId = await claimTestRun(gen, target);

    expect((await gen.get(target))?.runId).toBe(runId);
  });
});

describe("recheckHeadsAtSha", () => {
  const OTHER_CTX = parseTenantContext({ installationId: 101n });
  const OTHER_REPO_ID = brandWith(isRepoId, 201n);
  const NEXT_HEAD_SHA = "5f0c6a2b9d1e4c3a8b7f6e5d4c3b2a1908f7e6d5";

  const UNMET_CI: readonly UnmetCondition[] = [
    {
      kind: "ci",
      setBy: "repo",
      failed: [],
      running: ["build"],
      missing: [],
      permissionMissing: false,
    },
  ];

  interface HeldSeed {
    readonly ctx?: ScopeContext;
    readonly repoId?: RepoId;
    readonly prNumber?: number;
    readonly unmet?: readonly UnmetCondition[];
  }

  async function seedHeldAt(seed: HeldSeed = {}) {
    const ctx = seed.ctx ?? GATE_CTX;
    const triggered = await createIngestRoutines(
      shared.handle,
      ctx,
    ).triggerGeneration({
      pullRequest: {
        repoId: seed.repoId ?? GATE_REPO_ID,
        prNumber: seed.prNumber ?? 7,
        state: PrStates.OPEN,
      },
      headSha: GATE_HEAD_SHA,
      debounceSeconds: 0,
    });
    const pullRequestId = triggered.pullRequest.id;
    const held = await createGenerationProjection(shared.handle, ctx).markHeld(
      makeBriefTarget(pullRequestId, GATE_HEAD_SHA),
      seed.unmet ?? UNMET_CI,
    );
    expect(held.ok).toBe(true);
    return pullRequestId;
  }

  async function clearQueue() {
    await shared.harness.raw("delete from graphile_worker.jobs");
  }

  function recheckAtSha(ctx: ScopeContext = GATE_CTX, headSha = GATE_HEAD_SHA) {
    return createIngestRoutines(shared.handle, ctx).recheckHeadsAtSha({
      repoId: GATE_REPO_ID,
      headSha,
    });
  }

  it("queues each open PR whose current head is the held SHA", async () => {
    const first = await seedHeldAt();
    const second = await seedHeldAt({ prNumber: 8 });
    await clearQueue();

    const outcome = await recheckAtSha();

    expect(outcome.rechecked).toEqual([first, second]);
    expect(await countQueuedJobs(shared)).toBe(2);
    const row = await createGenerationProjection(shared.handle, GATE_CTX).get(
      makeBriefTarget(first, GATE_HEAD_SHA),
    );
    expect(row?.status).toBe(GenerationStatuses.HELD);
  });

  it("queues a status check's wake a CI burst's debounce out", async () => {
    await seedHeldAt();
    await clearQueue();

    await recheckAtSha();

    const rows = await shared.harness.raw(
      "select extract(epoch from run_at - now())::int as delay from graphile_worker.jobs",
    );
    expect(Number(rows[0]?.["delay"])).toBe(STATUS_CHECK_RECHECK_DELAY_SECONDS);
  });

  it("leaves a head held on no bots or ci item asleep", async () => {
    await seedHeldAt({ unmet: UNMET });
    await clearQueue();

    expect((await recheckAtSha()).rechecked).toEqual([]);
    expect(await countQueuedJobs(shared)).toBe(0);
  });

  it("wakes a head whose stored list holds an item this build cannot read", async () => {
    const pullRequestId = await seedHeldAt({
      unmet: [{ kind: "labels", setBy: "repo", labels: ["needs-brief"] }],
    });
    await shared.harness.raw(
      `update generation set unmet_conditions = '[{"kind":"deploy-window","setBy":"repo"},{"kind":"labels","setBy":"repo","labels":["needs-brief"]}]'`,
    );
    await clearQueue();

    expect((await recheckAtSha()).rechecked).toEqual([pullRequestId]);
  });

  it("leaves a final failure's locked job at the SHA alone", async () => {
    const pullRequestId = await seedHeldAt();
    const gen = createGenerationProjection(shared.handle, GATE_CTX);
    await failTestRun(gen, makeBriefTarget(pullRequestId, GATE_HEAD_SHA), {
      code: GenerationFailureCodes.GITHUB_ACCESS,
    });
    await shared.harness.raw(
      "update graphile_worker.jobs set locked_at = now()",
    );

    expect((await recheckAtSha()).rechecked).toEqual([]);
    expect(await countQueuedJobs(shared)).toBe(1);
  });

  it("rechecks a head held on labels while its job is locked", async () => {
    const pullRequestId = await seedHeldAt({
      unmet: [{ kind: "labels", setBy: "repo", labels: ["needs-brief"] }],
    });
    await shared.harness.raw(
      "update graphile_worker.jobs set locked_at = now()",
    );

    const outcome = await recheckAtSha();

    expect(outcome.rechecked).toEqual([pullRequestId]);
    expect(await countQueuedJobs(shared)).toBe(2);
  });

  it("wakes a head whose any group holds a ci member", async () => {
    const [ci] = UNMET_CI;
    if (ci === undefined || ci.kind === "any") {
      throw new Error("expected a plain ci item");
    }
    const unmet: readonly UnmetCondition[] = [
      { kind: "any", conditions: [ci, { kind: "never", setBy: "repo" }] },
    ];
    const pullRequestId = await seedHeldAt({ unmet });
    await clearQueue();

    expect((await recheckAtSha()).rechecked).toEqual([pullRequestId]);
  });

  it("never wakes another installation's PR at the same SHA", async () => {
    await seedHeldAt({ ctx: OTHER_CTX });
    await clearQueue();

    const outcome = await recheckAtSha();

    expect(outcome.rechecked).toEqual([]);
    expect(await countQueuedJobs(shared)).toBe(0);
  });

  it("wakes only the caller's installation when both hold the SHA", async () => {
    const own = await seedHeldAt();
    await seedHeldAt({ ctx: OTHER_CTX });
    await clearQueue();

    const outcome = await recheckAtSha();

    expect(outcome.rechecked).toEqual([own]);
    expect(await countQueuedJobs(shared)).toBe(1);
  });

  it("never wakes a PR in another repository at the same SHA", async () => {
    await seedHeldAt({ repoId: OTHER_REPO_ID });
    await clearQueue();

    expect((await recheckAtSha()).rechecked).toEqual([]);
    expect(await countQueuedJobs(shared)).toBe(0);
  });

  it("leaves a pending head at the SHA with no job alone", async () => {
    await trigger();
    await clearQueue();

    const outcome = await recheckAtSha();

    expect(outcome.rechecked).toEqual([]);
    expect(await countQueuedJobs(shared)).toBe(0);
  });

  it("keeps a waiting generate-large job at the SHA as it is", async () => {
    await seedHeldAt();
    await shared.harness.raw(
      "update graphile_worker.jobs set task_identifier = 'generate-large', run_at = now() + interval '1 hour'",
    );
    const readJobs = () =>
      shared.harness.raw(
        "select id, task_identifier, run_at from graphile_worker.jobs",
      );
    const before = await readJobs();

    const outcome = await recheckAtSha();

    expect(outcome.rechecked).toEqual([]);
    expect(await readJobs()).toEqual(before);
  });

  it("queues a fresh job beside a failed head's locked job at the SHA", async () => {
    const triggered = await trigger();
    const pullRequestId = triggered.pullRequest.id;
    await failTestRun(
      createGenerationProjection(shared.handle, GATE_CTX),
      makeBriefTarget(pullRequestId, GATE_HEAD_SHA),
      { code: GenerationFailureCodes.PROVIDER_TIMEOUT },
    );
    await shared.harness.raw(
      "update graphile_worker.jobs set locked_at = now()",
    );

    const outcome = await recheckAtSha();

    expect(outcome.rechecked).toEqual([pullRequestId]);
    expect(await countQueuedJobs(shared)).toBe(2);
  });

  it("queues a fresh job beside a pending head's locked job", async () => {
    const triggered = await trigger();
    await shared.harness.raw(
      "update graphile_worker.jobs set locked_at = now()",
    );

    await recheckAtSha();

    const keys = await shared.harness.raw(
      "select key from graphile_worker.jobs order by id",
    );
    expect(keys.map((job) => job["key"])).toEqual([
      null,
      `generate:${triggered.pullRequest.id}`,
    ]);
  });

  it("queues nothing for a head at the SHA a run has claimed", async () => {
    const triggered = await trigger();
    await claimTestRun(
      createGenerationProjection(shared.handle, GATE_CTX),
      makeBriefTarget(triggered.pullRequest.id, GATE_HEAD_SHA),
    );
    await clearQueue();

    expect((await recheckAtSha()).rechecked).toEqual([]);
    expect(await countQueuedJobs(shared)).toBe(0);
  });

  it("queues nothing for a closed PR whose head is held", async () => {
    await seedHeldAt();
    await createIngestRoutines(shared.handle, GATE_CTX).recordState({
      repoId: GATE_REPO_ID,
      prNumber: 7,
      state: PrStates.CLOSED,
      closedAt: new Date(),
    });
    await clearQueue();

    expect((await recheckAtSha()).rechecked).toEqual([]);
    expect(await countQueuedJobs(shared)).toBe(0);
  });

  it("queues nothing for a held SHA the PR has pushed past", async () => {
    await seedHeldAt();
    await createIngestRoutines(shared.handle, GATE_CTX).triggerGeneration({
      pullRequest: { repoId: GATE_REPO_ID, prNumber: 7, state: PrStates.OPEN },
      headSha: NEXT_HEAD_SHA,
      debounceSeconds: 0,
    });
    await clearQueue();

    expect((await recheckAtSha()).rechecked).toEqual([]);
    expect(await countQueuedJobs(shared)).toBe(0);
  });

  describe("with what reported on the head", () => {
    const EARLY_DELAY_SECONDS = 2;
    const CI: UnmetPlainCondition = {
      kind: "ci",
      setBy: "repo",
      failed: ["lint"],
      running: ["build"],
      missing: ["e2e"],
      permissionMissing: false,
    };
    const BOT: UnmetPlainCondition = {
      kind: "bots",
      setBy: "repo",
      bot: "coderabbit",
      verdict: "finished",
      state: "running",
    };
    const LABELS: UnmetPlainCondition = {
      kind: "labels",
      setBy: "repo",
      labels: ["needs-brief"],
    };
    const ALL_CI = ["lint", "build", "e2e"];

    function reportAtSha(
      passed: readonly string[],
      finishedBots: readonly ReviewBot[] = [],
      headSha = GATE_HEAD_SHA,
    ) {
      const input: RecheckHeadsAtShaInput = {
        repoId: GATE_REPO_ID,
        headSha,
        reported: {
          passed: new Set(passed),
          finishedBots: new Set(finishedBots),
        },
      };
      return createIngestRoutines(shared.handle, GATE_CTX).recheckHeadsAtSha(
        input,
      );
    }

    function readJobs() {
      return shared.harness.raw(
        "select task_identifier as task, split_part(key, ':', 1) as key, extract(epoch from run_at - updated_at)::int as delay from graphile_worker.jobs order by id",
      );
    }

    const DELAYED_JOB = {
      task: "generate",
      key: "generate",
      delay: STATUS_CHECK_RECHECK_DELAY_SECONDS,
    };
    const SECOND_LOOK = { ...DELAYED_JOB, key: "recheck-held" };
    const EARLY_JOBS = [
      { ...DELAYED_JOB, delay: EARLY_DELAY_SECONDS },
      SECOND_LOOK,
    ];

    /** The early job ran and left the head held, or its worker is gone. */
    function finishEarlyJob() {
      return shared.harness.raw(
        "delete from graphile_worker.jobs where key like 'generate:%'",
      );
    }

    /** Claims the head as the worker does, its recovery job queued with the claim. */
    async function claimWithRecovery(pullRequestId: PullRequestRowId) {
      const claimed = await createGenerationProjection(
        shared.handle,
        GATE_CTX,
      ).claimRun({
        target: makeBriefTarget(pullRequestId, GATE_HEAD_SHA),
        leaseMs: 120_000,
        from: new Date(0),
        to: new Date("2100-01-01"),
        settingsRevision: TEST_SETTINGS_REVISION,
        runModel: TEST_RUN_MODEL,
        recovery: { delaySeconds: 125 },
      });
      expect(claimed).toMatchObject({
        value: { kind: ClaimOutcomes.CLAIMED },
      });
    }

    interface HoldCase {
      readonly name: string;
      readonly unmet: readonly UnmetCondition[];
      readonly passed: readonly string[];
      readonly bots?: readonly ReviewBot[];
      readonly early: boolean;
    }

    it.each<HoldCase>([
      {
        name: "every ci name passed",
        unmet: [CI],
        passed: ALL_CI,
        early: true,
      },
      {
        name: "one ci name is still out",
        unmet: [CI],
        passed: ["lint", "build"],
        early: false,
      },
      {
        name: "the checks read lacks its permission",
        unmet: [{ ...CI, permissionMissing: true }],
        passed: ALL_CI,
        early: false,
      },
      {
        name: "the stored list was cut at its limit",
        unmet: [
          {
            ...CI,
            running: Array.from(
              { length: OVERLONG_LIST_LENGTH },
              (_, index) => `check-${index}`,
            ),
          },
        ],
        passed: [
          ...ALL_CI,
          ...Array.from(
            { length: OVERLONG_LIST_LENGTH },
            (_, index) => `check-${index}`,
          ),
        ],
        early: false,
      },
      {
        name: "the awaited bot finished",
        unmet: [BOT],
        passed: [],
        bots: ["coderabbit"],
        early: true,
      },
      {
        name: "another bot finished",
        unmet: [BOT],
        passed: [],
        bots: ["claude"],
        early: false,
      },
      {
        name: "the bot finished but owes an approval",
        unmet: [{ ...BOT, verdict: "approved", state: "not-approved" }],
        passed: [],
        bots: ["coderabbit"],
        early: false,
      },
      {
        name: "ci passed while the bot still runs",
        unmet: [CI, BOT],
        passed: ALL_CI,
        early: false,
      },
      {
        name: "ci passed and the bot finished",
        unmet: [CI, BOT],
        passed: ALL_CI,
        bots: ["coderabbit"],
        early: true,
      },
      {
        name: "ci passed while a label is still missing",
        unmet: [CI, LABELS],
        passed: ALL_CI,
        early: false,
      },
      {
        name: "one member of the any group passed",
        unmet: [{ kind: "any", conditions: [LABELS, CI, BOT] }],
        passed: [],
        bots: ["coderabbit"],
        early: true,
      },
      {
        name: "no member of the any group passed",
        unmet: [{ kind: "any", conditions: [LABELS, CI, BOT] }],
        passed: ["lint"],
        early: false,
      },
      {
        name: "the any group passed and an item outside it did not",
        unmet: [BOT, { kind: "any", conditions: [LABELS, CI] }],
        passed: ALL_CI,
        early: false,
      },
    ])("runs early: $early, when $name", async (hold) => {
      const pullRequestId = await seedHeldAt({ unmet: hold.unmet });
      await clearQueue();

      const outcome = await reportAtSha(hold.passed, hold.bots);

      expect(outcome).toEqual({
        rechecked: [pullRequestId],
        recheckedEarly: hold.early ? [pullRequestId] : [],
      });
      expect(await readJobs()).toEqual(hold.early ? EARLY_JOBS : [DELAYED_JOB]);
    });

    it("keeps the delay on a stored item this build cannot read", async () => {
      await seedHeldAt({ unmet: [CI] });
      await shared.harness.raw(
        `update generation set unmet_conditions = '[{"kind":"deploy-window","setBy":"repo"},${JSON.stringify(CI)}]'`,
      );
      await clearQueue();

      expect((await reportAtSha(ALL_CI)).recheckedEarly).toEqual([]);
      expect(await readJobs()).toEqual([DELAYED_JOB]);
    });

    it("brings the waiting delayed job forward and keeps a second look", async () => {
      await seedHeldAt({ unmet: [CI] });
      await clearQueue();
      await recheckAtSha();

      await reportAtSha(ALL_CI);

      expect(await readJobs()).toEqual(EARLY_JOBS);
    });

    it("keeps the second look when a review triggers before the early job runs", async () => {
      await seedHeldAt({ unmet: [CI] });
      await clearQueue();
      await reportAtSha(ALL_CI);

      await seedHeldAt({ unmet: [CI] });
      await finishEarlyJob();

      expect(await readJobs()).toEqual([SECOND_LOOK]);
    });

    it("adds no check for a report the second look will read", async () => {
      await seedHeldAt({ unmet: [CI] });
      await clearQueue();
      await reportAtSha(ALL_CI);
      await finishEarlyJob();

      expect((await recheckAtSha()).rechecked).toEqual([]);
      expect(await readJobs()).toEqual([SECOND_LOOK]);
    });

    it("drops the second look once a run claims the head", async () => {
      const pullRequestId = await seedHeldAt({ unmet: [CI] });
      await clearQueue();
      await reportAtSha(ALL_CI);
      await finishEarlyJob();

      await claimWithRecovery(pullRequestId);

      expect(await readJobs()).toEqual([
        expect.objectContaining({ key: "recover-generation" }),
      ]);
    });

    it("keeps the retries of a second look that claims the head itself", async () => {
      const pullRequestId = await seedHeldAt({ unmet: [CI] });
      await clearQueue();
      await reportAtSha(ALL_CI);
      await finishEarlyJob();
      await shared.harness.raw(
        "update graphile_worker.jobs set locked_at = now(), attempts = 1",
      );
      const readRetries = () =>
        shared.harness.raw(
          "select key, attempts, max_attempts from graphile_worker.jobs where key like 'recheck-held:%'",
        );
      const before = await readRetries();

      await claimWithRecovery(pullRequestId);

      expect(before).toHaveLength(1);
      expect(await readRetries()).toEqual(before);
    });

    it.each([
      ["another task", "task_identifier = 'generate-large'"],
      ["a retry's backoff", "attempts = 1"],
      ["a due start", "run_at = now() - interval '1 second'"],
    ])("leaves a job waiting on %s as it is", async (_name, change) => {
      await seedHeldAt({ unmet: [CI] });
      await clearQueue();
      await recheckAtSha();
      await shared.harness.raw(`update graphile_worker.jobs set ${change}`);
      const readRows = () =>
        shared.harness.raw("select * from graphile_worker.jobs");
      const before = await readRows();

      expect((await reportAtSha(ALL_CI)).rechecked).toEqual([]);
      expect(await readRows()).toEqual(before);
    });

    it("keeps the delay beside a job a worker holds", async () => {
      await seedHeldAt({ unmet: [CI] });
      await shared.harness.raw(
        "update graphile_worker.jobs set locked_at = now()",
      );

      expect((await reportAtSha(ALL_CI)).recheckedEarly).toEqual([]);
      expect((await readJobs()).at(-1)).toEqual(DELAYED_JOB);
    });

    it("leaves a new push's debounce alone when the old head reports", async () => {
      await seedHeldAt({ unmet: [CI] });
      await clearQueue();
      await createIngestRoutines(shared.handle, GATE_CTX).triggerGeneration({
        pullRequest: {
          repoId: GATE_REPO_ID,
          prNumber: 7,
          state: PrStates.OPEN,
        },
        headSha: NEXT_HEAD_SHA,
      });
      const before = await readJobs();

      expect((await reportAtSha(ALL_CI)).rechecked).toEqual([]);
      expect(
        (await reportAtSha(ALL_CI, [], NEXT_HEAD_SHA)).recheckedEarly,
      ).toEqual([]);
      expect(await readJobs()).toEqual(before);
    });
  });

  it("queues nothing in the url-box owner world", async () => {
    await seedHeldAt();
    await clearQueue();

    const ownerCtx = parseScopeContext({ ownerUserId: GATE_REVIEWER });

    expect((await recheckAtSha(ownerCtx)).rechecked).toEqual([]);
    expect(await countQueuedJobs(shared)).toBe(0);
  });
});
