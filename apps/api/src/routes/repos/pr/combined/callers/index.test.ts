import { RenewalFailureCodes, RepoFileKinds } from "github";
import { FakeFailures, makeFakeGitHub } from "github/testing";
import { expect, it } from "vitest";
import { PR_NUMBER, REPO_SLUG } from "../../../../../../test/fixtures";
import { testLogger } from "../../../../../../test/logging";
import {
  arrangeFakePullRequest,
  makeFakePullRequestInfo,
} from "../../../../../../test/reviewer-github";
import { readRelatedCode } from "./index";

const [owner = "", repo = ""] = REPO_SLUG.split("/");
const REPO = { owner, repo };
const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);
const MERGE = "c".repeat(40);
const PATH = "Brief.tsx";
const OLD = "export const delay = 30000;";
const NEW = "export const delay = 10000;";
const USE = 'import { delay } from "./shared";\nsetInterval(load, delay);';
const CANDIDATE = {
  baseSha: BASE,
  headSha: HEAD,
  mergeBaseSha: MERGE,
  index: { ref: HEAD, paths: [PATH], truncated: false },
};

function arrangeSources() {
  const fake = makeFakeGitHub();
  const repoId = 424242;
  const info = {
    ...makeFakePullRequestInfo({ repoId }),
    baseSha: BASE,
    headSha: HEAD,
    additions: 1,
    deletions: 1,
  };
  arrangeFakePullRequest(fake, { repoId, info });
  const diff = `diff --git a/shared.ts b/shared.ts
index 1111111..2222222 100644
--- a/shared.ts
+++ b/shared.ts
@@ -1 +1 @@
-${OLD}
+${NEW}
`;
  fake.addCompare(REPO, { base: BASE, head: HEAD }, { diff, mergeBase: MERGE });
  function addFile(
    ref: string,
    path: string,
    content: string,
    blobSha: string,
  ) {
    const file = {
      kind: RepoFileKinds.FILE,
      blobSha,
      size: content.length,
      content,
    };
    fake.addRepoFile(REPO, { ref, path }, file);
  }
  for (const ref of [MERGE, HEAD]) {
    addFile(ref, "shared.ts", ref === HEAD ? NEW : OLD, ref);
    addFile(ref, PATH, USE, "d".repeat(40));
  }
  const credential = {
    readToken: async () => ({ ok: true, value: "viewer-token" }) as const,
    renewToken: async () =>
      ({ ok: false, error: { code: RenewalFailureCodes.REFUSED } }) as const,
  };
  const github = fake.bindReviewerGitHub(credential, { log: testLogger() });
  const access = {
    github,
    repoId: info.repoId,
    repoFullName: REPO_SLUG,
    prNumber: PR_NUMBER,
  };
  return { fake, access };
}

it("returns only pinned evidence ranges and the verified effect", async () => {
  const { access } = arrangeSources();
  const result = await readRelatedCode(access, CANDIDATE);
  expect(result).toEqual({
    callers: [
      {
        symbol: "delay",
        before: { ref: MERGE, path: "shared.ts", from: 1, to: 1, value: 30000 },
        after: { ref: HEAD, path: "shared.ts", from: 1, to: 1, value: 10000 },
        use: { ref: HEAD, path: PATH, from: 2, to: 2 },
      },
    ],
    gaps: [],
  });
});

it.each([
  [HEAD, PATH],
  [MERGE, "shared.ts"],
])("drops verified evidence on access loss for %s %s", async (ref, path) => {
  const { fake, access } = arrangeSources();
  const first = await readRelatedCode(access, CANDIDATE);
  expect(first.callers).toHaveLength(1);
  fake.failRepoFile(REPO, { ref, path }, FakeFailures.FORBIDDEN);
  const result = await readRelatedCode(access, CANDIDATE);
  expect(result).toEqual({ callers: [], gaps: ["unavailable"] });
});

it.each([
  { ...CANDIDATE, index: undefined },
  { ...CANDIDATE, index: { ...CANDIDATE.index, ref: BASE } },
  { ...CANDIDATE, headSha: "main", index: { ...CANDIDATE.index, ref: "main" } },
])("avoids a repository read without a pinned index %j", async (candidate) => {
  const { fake, access } = arrangeSources();
  const result = await readRelatedCode(access, candidate);
  expect(result.callers).toEqual([]);
  expect(result.gaps.length).toBeGreaterThan(0);
  expect(fake.listCalls("fetchPullRequest")).toEqual([]);
});

it.each([
  { headSha: "e".repeat(40) },
  { baseSha: "f".repeat(40) },
  { changedFiles: 2 },
  { additions: 2 },
])(
  "withholds callers for a moved or incomplete comparison %j",
  async (change) => {
    const { fake, access } = arrangeSources();
    fake.updatePullRequest({ ...REPO, prNumber: PR_NUMBER }, change);
    const result = await readRelatedCode(access, CANDIDATE);
    expect(result.callers).toEqual([]);
    expect(result.gaps.length).toBeGreaterThan(0);
    expect(fake.listCalls("fetchRepoFile")).toEqual([]);
  },
);

it("starts no file reads after cancellation during the diff", async () => {
  const { access, fake } = arrangeSources();
  const request = new AbortController();
  const reader = access.github.forRepo(REPO);
  const github: typeof access.github = {
    ...access.github,
    forRepo: () => ({
      ...reader,
      async fetchCheckedCompareDiff(span) {
        const result = await reader.fetchCheckedCompareDiff(span);
        request.abort();
        return result;
      },
    }),
  };
  const result = await readRelatedCode(
    { ...access, github },
    CANDIDATE,
    request.signal,
  );
  expect(result.callers).toHaveLength(0);
  expect(fake.listCalls("fetchRepoFile")).toEqual([]);
});
