import { setTimeout as sleep } from "node:timers/promises";
import { MAX_BRIEFED_CHANGED_FILES } from "brief-core/types";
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
  captureLogger,
  ctx,
  FIRST_ATTEMPT,
  harness,
  HEAD_1,
  HEAD_2,
  interceptInstallationRepo,
  makeGitHub,
  makeLargePoolTask,
  makePullRequestInfo,
  makeRecoveryTask,
  makeTarget,
  makeTask,
  openPerTestHarness,
  PR_REF,
  REPO,
  setUpHarness,
  stubGenerator,
  trigger,
  type TriggeredJob,
} from "./helpers";

setUpHarness();

const CHILD_PR_NUMBER = 8;
const PAST_BRIEFED_FILE_CAP = MAX_BRIEFED_CHANGED_FILES + 1;
const SLOW_READ_MS = 200;
/** A stalled CI machine can take longer than the one second default. */
const REACHED_TIMEOUT_MS = 10_000;

/** PR #7 under the open child `arrangeChildPullRequest` adds. */
const RECORDED_STACK = {
  members: [
    { number: PR_REF.prNumber, title: "stub PR" },
    { number: CHILD_PR_NUMBER, title: "Child" },
  ],
  index: 1,
};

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

function arrangeChildPullRequest(github: FakeGitHub): void {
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
      await vi.waitFor(
        () => expect([...started].toSorted()).toEqual(FIRST_CALLS.toSorted()),
        REACHED_TIMEOUT_MS,
      );
    } finally {
      release.resolve();
      await run;
    }

    const row = await readSecondHeadRow(second.pr);
    expect(row?.status).toBe(GenerationStatuses.SUCCEEDED);
  });

  it.each(["fetchPullRequestFiles", "fetchDiff"] as const)(
    "ends as the %s failure when the span read fails too",
    async (operation) => {
      const github = makeGitHub(HEAD_1);
      const second = await pushSecondHead(github);
      github.failOn(operation, FakeFailures.NOT_FOUND);
      github.failOn("fetchCheckedCompareDiff", FakeFailures.SERVER_ERROR);
      const generator = stubGenerator();

      await makeTask({ github, generator })(second.payload, {
        job: FIRST_ATTEMPT,
      });

      const row = await readSecondHeadRow(second.pr);
      expect(row?.status).toBe(GenerationStatuses.FAILED);
      expect(row?.errorCode).toBe(GenerationFailureCodes.GITHUB_ACCESS);
      expect(generator.calls).toEqual([]);
    },
  );

  it("retries on the files failure when the diff was refused first", async () => {
    const github = makeGitHub(HEAD_1);
    const second = await pushSecondHead(github);
    github.failOn("fetchPullRequestFiles", FakeFailures.SERVER_ERROR);
    github.failOn("fetchDiff", FakeFailures.NOT_FOUND);
    let isReadingFiles = false;
    interceptInstallationRepo(github, (client) => ({
      ...client,
      async fetchPullRequestFiles(prNumber) {
        isReadingFiles = true;
        await sleep(SLOW_READ_MS);
        const answer = await client.fetchPullRequestFiles(prNumber);
        isReadingFiles = false;
        return answer;
      },
    }));

    await expect(
      makeTask({ github })(second.payload, { job: FIRST_ATTEMPT }),
    ).rejects.toThrow("failed to fetchPullRequestFiles");

    expect(isReadingFiles).toBe(false);
    const row = await readSecondHeadRow(second.pr);
    expect(row?.errorCode).toBe(GenerationFailureCodes.GITHUB_UNAVAILABLE);
  });

  it("ends only once the span read has answered when the files fail", async () => {
    const github = makeGitHub(HEAD_1);
    const second = await pushSecondHead(github);
    github.failOn("fetchPullRequestFiles", FakeFailures.NOT_FOUND);
    let running = 0;
    interceptInstallationRepo(github, (client) => ({
      ...client,
      async fetchMergeBase(span) {
        running += 1;
        await sleep(SLOW_READ_MS);
        const answer = await client.fetchMergeBase(span);
        running -= 1;
        return answer;
      },
    }));

    await makeTask({ github })(second.payload, { job: FIRST_ATTEMPT });

    expect(github.listCalls("fetchMergeBase")).not.toEqual([]);
    expect(running).toBe(0);
  });

  it("reads no compare diff for a later push past the file cap", async () => {
    const github = makeGitHub(HEAD_1);
    const second = await pushSecondHead(github);
    github.updatePullRequest(PR_REF, { changedFiles: PAST_BRIEFED_FILE_CAP });
    github.failOn("fetchDiff", FakeFailures.NOT_ACCEPTABLE);
    const readBefore = github.listCalls("fetchCheckedCompareDiff").length;

    await makeLargePoolTask({ github })(second.payload);

    const row = await readSecondHeadRow(second.pr);
    expect(row?.errorCode).toBe(GenerationFailureCodes.DIFF_TOO_LARGE);
    const compares = github.listCalls("fetchCheckedCompareDiff");
    expect(compares.slice(readBefore)).toEqual([]);
  });

  it("still reads the span past the file cap when GitHub serves the diff", async () => {
    const github = makeGitHub(HEAD_1);
    const second = await pushSecondHead(github);
    github.updatePullRequest(PR_REF, { changedFiles: PAST_BRIEFED_FILE_CAP });
    github.failOn("fetchCheckedCompareDiff", FakeFailures.SERVER_ERROR);

    await expect(
      makeLargePoolTask({ github })(second.payload, { job: FIRST_ATTEMPT }),
    ).rejects.toThrow("generate: revision span read failed");
  });

  it("keeps a newer stack stored while the span read runs", async () => {
    const github = makeGitHub(HEAD_1);
    const second = await pushSecondHead(github);
    arrangeChildPullRequest(github);
    const release = Promise.withResolvers<void>();
    interceptInstallationRepo(github, (client) => ({
      ...client,
      async fetchMergeBase(span) {
        await release.promise;
        return client.fetchMergeBase(span);
      },
    }));
    const { pullRequests } = createTenantRepository(harness.handle, ctx);
    const newer = {
      members: [...RECORDED_STACK.members, { number: 9, title: "Grandchild" }],
      index: 1,
    };

    const run = makeTask({ github })(second.payload);
    try {
      await vi.waitFor(async () => {
        const row = await pullRequests.getById(second.pr.id);
        expect(row?.stack).toEqual(RECORDED_STACK);
      }, REACHED_TIMEOUT_MS);
      await pullRequests.recordStack(second.pr.id, {
        stack: newer,
        readAt: new Date(),
      });
    } finally {
      release.resolve();
      await run;
    }

    const row = await pullRequests.getById(second.pr.id);
    expect(row?.stack).toEqual(newer);
  });

  it("writes the brief when the stack cannot be recorded", async () => {
    await openPerTestHarness();
    const github = makeGitHub(HEAD_1);
    const { pr, payload } = await trigger(HEAD_1);
    arrangeChildPullRequest(github);
    await harness.raw(
      "alter table pull_request add constraint no_stack check (stack is null)",
    );
    const { logger, readLines } = captureLogger();

    await makeTask({ github, log: logger })(payload, { job: FIRST_ATTEMPT });

    const projection = createGenerationProjection(harness.handle, ctx);
    const row = await projection.get(makeTarget(pr, HEAD_1));
    expect(row?.status).toBe(GenerationStatuses.SUCCEEDED);
    expect(readLines()).toContainEqual(
      expect.objectContaining({
        level: "warn",
        msg: "generate: stack could not be recorded",
        error: expect.stringContaining("Failed query"),
      }),
    );
  });

  it("records the stack but no config when the span read fails", async () => {
    const github = makeGitHub(HEAD_1);
    const second = await pushSecondHead(github);
    arrangeChildPullRequest(github);
    github.failOn("fetchCheckedCompareDiff", FakeFailures.SERVER_ERROR);

    await expect(
      makeTask({ github })(second.payload, { job: FIRST_ATTEMPT }),
    ).rejects.toThrow("generate: revision span read failed");

    const { pullRequests } = createTenantRepository(harness.handle, ctx);
    const stored = await pullRequests.getById(second.pr.id);
    expect(stored?.stack).toEqual(RECORDED_STACK);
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
