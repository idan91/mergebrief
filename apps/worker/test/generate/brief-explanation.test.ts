import { setTimeout as sleep } from "node:timers/promises";
import { FakeFailures, type FakeGitHub } from "github/testing";
import { createI18n } from "i18n";
import {
  createArtifactStore,
  createGenerationProjection,
  type PullRequestRow,
} from "persistence";
import { GenerationPhases, GenerationStatuses } from "types/generations";
import { expect, it, vi } from "vitest";
import type { BriefExplainer } from "../../src/task/explanation-automatic/types";
import { buildEntryCommentBody } from "../../src/task/entry-comment";
import {
  BASE,
  countStartedRuns,
  ctx,
  harness,
  HEAD_1,
  HEAD_2,
  makeConnectionError,
  makeEntryLink,
  makeGitHub,
  makePullRequestInfo,
  makeSyncEntryTask,
  makeTarget,
  makeTask,
  PR_REF,
  readLiveBodies,
  readRowStatus,
  setUpHarness,
  stubGenerator,
  trigger,
  type TaskOverrides,
} from "./helpers";

setUpHarness();

const TIMES = { waitMs: 20, limitMs: 60_000, stopGraceMs: 20 };
const LONG_LIMIT_MS = 60_000;
const POLL_MS = 5;
const READY_BODY = buildEntryCommentBody(createI18n().t, makeEntryLink(HEAD_1));

/** What a reader could see at one moment of the run. */
async function readScene(pr: PullRequestRow, github: FakeGitHub) {
  const { briefs } = createArtifactStore(harness.handle, ctx);
  const projection = createGenerationProjection(harness.handle, ctx);
  const [stored, open, row] = await Promise.all([
    briefs.has(pr.id, BASE, HEAD_1),
    briefs.listOpenForPullRequest(pr.id),
    projection.get(makeTarget(pr, HEAD_1)),
  ]);
  return {
    stored,
    open: open.length === 1,
    status: row?.status,
    phase: row?.phase,
    ready: readLiveBodies(github).includes(READY_BODY),
  };
}

async function openRun(overrides: TaskOverrides = {}) {
  const { pr, payload } = await trigger(HEAD_1);
  const github = overrides.github ?? makeGitHub(HEAD_1);
  const explainer = {
    isOwed: vi.fn<BriefExplainer["isOwed"]>(async () => true),
    write: vi.fn<BriefExplainer["write"]>(async () => undefined),
    queue: vi.fn<BriefExplainer["queue"]>(async () => undefined),
  };
  return {
    pr,
    github,
    payload,
    explainer,
    readScene: () => readScene(pr, github),
    run: (extra: TaskOverrides = {}) =>
      makeTask({ ...overrides, github, explainer, ...extra })(payload),
  };
}

it("shows the brief only once its explanation is written", async () => {
  const { pr, explainer, readScene: read, run } = await openRun();
  const during: unknown[] = [];
  explainer.write.mockImplementation(async () => {
    during.push(await read());
  });
  await run();

  expect(during).toEqual([
    {
      stored: true,
      open: false,
      status: GenerationStatuses.RUNNING,
      phase: GenerationPhases.EXPLAINING,
      ready: false,
    },
  ]);
  expect(await read()).toMatchObject({
    open: true,
    status: GenerationStatuses.SUCCEEDED,
    ready: true,
  });

  const store = createArtifactStore(harness.handle, ctx);
  const brief = await store.briefs.get(pr.id, BASE, HEAD_1);
  expect(explainer.write.mock.calls[0]?.[0]).toEqual({
    ctx,
    pullRequestId: pr.id,
    briefId: brief?.id,
    repoId: pr.repoId,
    repoSlug: "acme/widget",
    prNumber: PR_REF.prNumber,
    baseSha: BASE,
    headSha: HEAD_1,
  });
  expect(explainer.queue).not.toHaveBeenCalled();
  expect(await countStartedRuns()).toBe(1);
});

it("opens the brief when the explanation takes too long, and ends with it", async () => {
  const opened = await openRun({ explanationTimes: TIMES });
  const { explainer, readScene: read, run } = opened;
  const written = Promise.withResolvers<void>();
  explainer.write.mockReturnValue(written.promise);
  const ended = run();

  await vi.waitFor(async () => {
    expect(await read()).toMatchObject({ open: true, ready: true });
  });
  expect(await read()).toMatchObject({ status: GenerationStatuses.RUNNING });

  written.resolve();
  await ended;
  expect(await read()).toMatchObject({ status: GenerationStatuses.SUCCEEDED });
});

it("ends at the limit when the explanation ignores its signal", async () => {
  const explanationTimes = { ...TIMES, limitMs: 40 };
  const {
    explainer,
    readScene: read,
    run,
  } = await openRun({
    explanationTimes,
  });
  const { promise: never } = Promise.withResolvers<void>();
  explainer.write.mockReturnValue(never);
  await run();

  const [, , limit] = explainer.write.mock.calls[0] ?? [];
  expect(limit?.signal.aborted).toBe(true);
  expect(await read()).toMatchObject({
    open: true,
    status: GenerationStatuses.SUCCEEDED,
  });
});

it("gives an explanation that asks for it a longer limit", async () => {
  const explanationTimes = { ...TIMES, limitMs: 40 };
  const { explainer, run } = await openRun({ explanationTimes });
  const seen: unknown[] = [];
  explainer.write.mockImplementation(async (_brief, _log, limit) => {
    const startedAt = Date.now();
    const deadline = limit.extendTo(LONG_LIMIT_MS);
    await sleep(explanationTimes.limitMs * 2);
    seen.push(limit.signal.aborted, limit.extendTo(1) === deadline);
    expect(deadline).toBeLessThanOrEqual(startedAt + LONG_LIMIT_MS);
    expect(deadline).toBeGreaterThan(Date.now());
  });
  await run();
  expect(seen).toEqual([false, true]);
});

it("stops the explanation and opens the brief when a push moves the head", async () => {
  const opened = await openRun({ headPollIntervalMs: POLL_MS });
  const { github, explainer, readScene: read, run } = opened;
  explainer.write.mockImplementation(async (_brief, _log, { signal }) => {
    github.addPullRequest(PR_REF, { info: makePullRequestInfo(HEAD_2) });
    await vi.waitFor(() => {
      expect(signal.aborted).toBe(true);
    });
  });
  await run();
  expect(await read()).toMatchObject({
    open: true,
    status: GenerationStatuses.SUPERSEDED,
  });
});

it("keeps an Entry sync from announcing a brief nobody can open yet", async () => {
  const { github, payload, explainer, readScene: read, run } = await openRun();
  const during: unknown[] = [];
  explainer.write.mockImplementation(async () => {
    await makeSyncEntryTask({ github })(payload);
    during.push(await read());
  });
  await run();
  expect(during).toEqual([expect.objectContaining({ ready: false })]);
});

it("leaves the explanation to a job when the run was not asked for one", async () => {
  const { pr, explainer, run } = await openRun();
  explainer.isOwed.mockResolvedValue(false);
  const statuses: unknown[] = [];
  explainer.queue.mockImplementation(async () => {
    statuses.push(await readRowStatus(pr, HEAD_1));
  });
  await run();
  expect(explainer.write).not.toHaveBeenCalled();
  expect(statuses).toEqual([GenerationStatuses.SUCCEEDED]);
});

it("leaves the explanation to a job when a failure settles on a Brief", async () => {
  const { pr, explainer, run } = await openRun();
  await run();
  const github = makeGitHub(HEAD_1);
  github.failOn("fetchPullRequestFiles", FakeFailures.NOT_FOUND);
  await run({ github });
  expect(await readRowStatus(pr, HEAD_1)).toBe(GenerationStatuses.SUCCEEDED);
  expect(explainer.write).toHaveBeenCalledOnce();
  expect(explainer.queue).toHaveBeenCalledOnce();
  const [queued] = explainer.queue.mock.calls[0] ?? [];
  expect(queued).toEqual(explainer.write.mock.calls[0]?.[0]);
});

it("writes nothing when no Brief was stored", async () => {
  const generator = stubGenerator();
  generator.failNextWith = makeConnectionError();
  const { run, explainer } = await openRun({ generator });
  await expect(run()).rejects.toThrow("Connection error.");
  expect(explainer.write).not.toHaveBeenCalled();
  expect(explainer.queue).not.toHaveBeenCalled();
});
