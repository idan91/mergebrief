import { createArtifactStore } from "persistence";
import { FakeFailures } from "github/testing";
import { GenerationStatuses } from "types/generations";
import { expect, it, vi } from "vitest";
import type { ExplainBrief } from "../../src/task/combined-automatic/types";
import {
  BASE,
  countStartedRuns,
  ctx,
  harness,
  HEAD_1,
  makeConnectionError,
  makeGitHub,
  makeTask,
  PR_REF,
  readRowStatus,
  setUpHarness,
  stubGenerator,
  trigger,
  type TaskOverrides,
} from "./helpers";

setUpHarness();

async function openRun(overrides: TaskOverrides = {}) {
  const { pr, payload } = await trigger(HEAD_1);
  const statuses: unknown[] = [];
  const explainBrief = vi.fn<ExplainBrief>(async () => {
    statuses.push(await readRowStatus(pr, HEAD_1));
  });
  const run = (extra: TaskOverrides = {}) =>
    makeTask({ ...overrides, ...extra, explainBrief })(payload);
  return { pr, run, explainBrief, statuses };
}

it("names the stored Brief once its row has succeeded", async () => {
  const { pr, run, explainBrief, statuses } = await openRun();
  await run();
  const store = createArtifactStore(harness.handle, ctx);
  const brief = await store.briefs.get(pr.id, BASE, HEAD_1);
  expect(explainBrief).toHaveBeenCalledOnce();
  expect(explainBrief.mock.calls[0]?.[0]).toEqual({
    ctx,
    pullRequestId: pr.id,
    briefId: brief?.id,
    repoId: pr.repoId,
    repoSlug: "acme/widget",
    prNumber: PR_REF.prNumber,
    baseSha: BASE,
    headSha: HEAD_1,
  });
  expect(statuses).toEqual([GenerationStatuses.SUCCEEDED]);
  expect(await countStartedRuns()).toBe(1);
});

it("asks again when a failure settles the row on its stored Brief", async () => {
  const { pr, run, explainBrief } = await openRun();
  await run();
  const github = makeGitHub(HEAD_1);
  github.failOn("fetchPullRequestFiles", FakeFailures.NOT_FOUND);
  await run({ github });
  expect(await readRowStatus(pr, HEAD_1)).toBe(GenerationStatuses.SUCCEEDED);
  const [first, second] = explainBrief.mock.calls;
  expect(explainBrief).toHaveBeenCalledTimes(2);
  expect(second?.[0]).toEqual(first?.[0]);
});

it("asks for nothing when no Brief was stored", async () => {
  const generator = stubGenerator();
  generator.failNextWith = makeConnectionError();
  const { run, explainBrief } = await openRun({ generator });
  await expect(run()).rejects.toThrow("Connection error.");
  expect(explainBrief).not.toHaveBeenCalled();
});
