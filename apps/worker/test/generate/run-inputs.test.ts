import {
  createGenerationProjection,
  createTenantRepository,
} from "persistence";
import { claimTestRun } from "persistence/testing";
import { FakeFailures, type FakeGitHub } from "github/testing";
import type { InstallationRepoClient } from "github";
import { GenerationFailureCodes, GenerationStatuses } from "types/generations";
import { describe, expect, it, vi } from "vitest";
import {
  ctx,
  FIRST_ATTEMPT,
  harness,
  HEAD_1,
  HEAD_2,
  interceptInstallationRepo,
  makeGitHub,
  makePullRequestInfo,
  makeRecoveryTask,
  makeTarget,
  makeTask,
  PR_REF,
  REPO,
  setUpHarness,
  stubGenerator,
  trigger,
  type TriggeredJob,
} from "./helpers";

setUpHarness();

const CHILD_PR_NUMBER = 8;

/** The five inputs, each named by the GitHub call it starts with. */
const FIRST_CALLS = [
  "fetchPullRequestFiles",
  "fetchDiff",
  "listOpenPullRequests",
  "fetchMergeBase",
  "fetchRepoFile",
] as const satisfies readonly (keyof InstallationRepoClient)[];

/** Briefs HEAD_1, then triggers HEAD_2, whose run reads a revision span. */
async function pushSecondHead(github: FakeGitHub): Promise<TriggeredJob> {
  const first = await trigger(HEAD_1);
  await makeTask({ github })(first.payload);
  github.updatePullRequest(PR_REF, { headSha: HEAD_2 });
  return trigger(HEAD_2);
}

async function readSecondHeadRow(pr: TriggeredJob["pr"]) {
  const projection = createGenerationProjection(harness.handle, ctx);
  return projection.get(makeTarget(pr, HEAD_2));
}

/** Another worker's claim on HEAD_2 whose lease ran out: a takeover skips the gates, so its run reads the config itself. */
async function lapseSecondHeadClaim(pr: TriggeredJob["pr"]): Promise<void> {
  const projection = createGenerationProjection(harness.handle, ctx);
  await claimTestRun(projection, makeTarget(pr, HEAD_2));
  await harness.raw(
    "update generation set lease_expires_at = now() - interval '1 second' where run_id is not null",
  );
}

/** Records each input read as it starts and answers none until `released`. */
function holdInputReads(
  github: FakeGitHub,
  released: Promise<void>,
): Set<string> {
  const started = new Set<string>();
  async function hold<Answer>(
    name: string,
    read: () => Promise<Answer>,
  ): Promise<Answer> {
    started.add(name);
    await released;
    return read();
  }
  interceptInstallationRepo(github, (client) => ({
    ...client,
    fetchPullRequestFiles: (prNumber) =>
      hold("fetchPullRequestFiles", () =>
        client.fetchPullRequestFiles(prNumber),
      ),
    fetchDiff: (prNumber) =>
      hold("fetchDiff", () => client.fetchDiff(prNumber)),
    listOpenPullRequests: () =>
      hold("listOpenPullRequests", () => client.listOpenPullRequests()),
    fetchMergeBase: (span) =>
      hold("fetchMergeBase", () => client.fetchMergeBase(span)),
    fetchRepoFile: (file) =>
      hold("fetchRepoFile", () => client.fetchRepoFile(file)),
  }));
  return started;
}

describe("generate task, the reads before the model call", () => {
  it("starts every read before any of them answers", async () => {
    const github = makeGitHub(HEAD_1);
    const second = await pushSecondHead(github);
    await lapseSecondHeadClaim(second.pr);
    const release = Promise.withResolvers<void>();
    const started = holdInputReads(github, release.promise);

    const run = makeRecoveryTask({ github })(second.payload);
    try {
      await vi.waitFor(() =>
        expect([...started].toSorted()).toEqual(FIRST_CALLS.toSorted()),
      );
    } finally {
      release.resolve();
      await run;
    }

    const row = await readSecondHeadRow(second.pr);
    expect(row?.status).toBe(GenerationStatuses.SUCCEEDED);
  });

  it("ends as the files failure when the span read fails too", async () => {
    const github = makeGitHub(HEAD_1);
    const second = await pushSecondHead(github);
    github.failOn("fetchPullRequestFiles", FakeFailures.NOT_FOUND);
    github.failOn("fetchCheckedCompareDiff", FakeFailures.SERVER_ERROR);
    const generator = stubGenerator();

    await makeTask({ github, generator })(second.payload, {
      job: FIRST_ATTEMPT,
    });

    const row = await readSecondHeadRow(second.pr);
    expect(row?.status).toBe(GenerationStatuses.FAILED);
    expect(row?.errorCode).toBe(GenerationFailureCodes.GITHUB_ACCESS);
    expect(generator.calls).toEqual([]);
  });

  it("records the stack but no config when the span read fails", async () => {
    const github = makeGitHub(HEAD_1);
    const second = await pushSecondHead(github);
    github.addPullRequest(
      { ...REPO, prNumber: CHILD_PR_NUMBER },
      {
        info: {
          ...makePullRequestInfo(HEAD_2),
          title: "Child",
          headRef: "feature/child",
          baseRef: "feature/stub",
        },
      },
    );
    github.failOn("fetchCheckedCompareDiff", FakeFailures.SERVER_ERROR);

    await expect(
      makeTask({ github })(second.payload, { job: FIRST_ATTEMPT }),
    ).rejects.toThrow("generate: revision span read failed");

    const { pullRequests } = createTenantRepository(harness.handle, ctx);
    const stored = await pullRequests.getById(second.pr.id);
    expect(stored?.stack).toEqual({
      members: [
        { number: PR_REF.prNumber, title: "stub PR" },
        { number: CHILD_PR_NUMBER, title: "Child" },
      ],
      index: 1,
    });
    const row = await readSecondHeadRow(second.pr);
    expect(row?.repoConfig).toBeNull();
  });

  it.each(["fetchPullRequestFiles", "fetchDiff"] as const)(
    "records no repo config when %s fails",
    async (operation) => {
      const github = makeGitHub(HEAD_1);
      const second = await pushSecondHead(github);
      github.failOn(operation, FakeFailures.NOT_FOUND);

      await makeTask({ github })(second.payload, { job: FIRST_ATTEMPT });

      const row = await readSecondHeadRow(second.pr);
      expect(row?.errorCode).toBe(GenerationFailureCodes.GITHUB_ACCESS);
      expect(row?.repoConfig).toBeNull();
    },
  );
});
