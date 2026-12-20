import { expect, it } from "vitest";
import { makeFakeGitHub } from "../../src/testing";
import { bindReviewerGitHub, GitHubApiErrorCodes } from "../../src";
import {
  OLD_TOKEN,
  REPO,
  formatTokenAuthorization,
  makeLogger,
  makeOctokitFactory,
  stubCredential,
  stubGitHubFetch,
  type GitHubFetchStub,
  type StubResponse,
} from "./helpers";
import { HEAD_SHA, OPERATOR_READS, TREE_SHA } from "./contract/consts";

const STALL_TEST_TIMEOUT_MS = 4_000;
const COMMIT_PATH = `/repos/acme/widgets/git/commits/${HEAD_SHA}`;
const TREE_PATH = `/repos/acme/widgets/git/trees/${TREE_SHA}`;
const COMMIT = {
  status: 200,
  body: {
    sha: HEAD_SHA,
    tree: { sha: TREE_SHA, url: "https://invalid.example" },
  },
};
const FILE = { path: "src/Inbox.tsx", type: "blob", mode: "100644" };
const TREE = { sha: TREE_SHA, tree: [FILE], truncated: false };
const UNAVAILABLE = {
  ok: false,
  error: { code: GitHubApiErrorCodes.REQUEST_FAILED },
};

function bindRepo(stub: GitHubFetchStub) {
  const github = bindReviewerGitHub(stubCredential(OLD_TOKEN, undefined), {
    log: makeLogger(),
    octokitFactory: makeOctokitFactory(stub),
    operatorReads: OPERATOR_READS,
  });
  return github.forRepo(REPO);
}

function stubTree(response: StubResponse) {
  return stubGitHubFetch(({ path }) =>
    path === COMMIT_PATH ? COMMIT : response,
  );
}

it.each(["main", "abcdef0", "0".repeat(40), `${HEAD_SHA}/../main`])(
  "rejects an unpinned ref %s before contacting GitHub",
  async (ref) => {
    const stub = stubGitHubFetch(() => COMMIT);
    const result = await bindRepo(stub).fetchRepoTree(ref);
    expect(result).toMatchObject(UNAVAILABLE);
    expect(stub.requests).toHaveLength(0);
  },
);

it("lists only regular blobs and preserves GitHub truncation", async () => {
  const tree = [
    { path: "src", type: "tree", mode: "040000" },
    FILE,
    { path: "tool", type: "blob", mode: "100755" },
    { path: "link.ts", type: "blob", mode: "120000" },
    { path: "other", type: "commit", mode: "160000" },
  ];
  const stub = stubTree({
    status: 200,
    body: { ...TREE, tree, truncated: true },
  });
  const result = await bindRepo(stub).fetchRepoTree(HEAD_SHA);

  expect(result).toEqual({
    ok: true,
    value: { ref: HEAD_SHA, paths: ["src/Inbox.tsx", "tool"], truncated: true },
  });
  const authorization = formatTokenAuthorization(OLD_TOKEN);
  expect(stub.requests).toEqual([
    { method: "GET", path: COMMIT_PATH, search: "", authorization },
    { method: "GET", path: TREE_PATH, search: "?recursive=1", authorization },
  ]);
});

it.each([
  { sha: TREE_SHA, tree: { sha: HEAD_SHA } },
  { sha: HEAD_SHA, tree: { sha: "../other" } },
])(
  "rejects a mismatched commit or unsafe tree id before the second read",
  async (body) => {
    const stub = stubGitHubFetch(() => ({ status: 200, body }));
    const result = await bindRepo(stub).fetchRepoTree(HEAD_SHA);
    expect(result).toMatchObject(UNAVAILABLE);
    expect(stub.requests).toHaveLength(1);
  },
);

it.each([
  { ...TREE, sha: HEAD_SHA },
  { ...TREE, truncated: undefined },
  { ...TREE, tree: [{ ...FILE, path: "../outside.ts" }] },
  { ...TREE, tree: [{ ...FILE, path: "src/%2e%2e/code.ts" }] },
  { ...TREE, tree: [{ ...FILE, mode: "unknown" }] },
])("refuses a mismatched or malformed tree", async (body) => {
  const stub = stubTree({ status: 200, body });
  const result = await bindRepo(stub).fetchRepoTree(HEAD_SHA);
  expect(result).toMatchObject(UNAVAILABLE);
});

it("bounds all tree entries before validating the retained prefix", async () => {
  const tree = Array.from({ length: 4095 }, (_, index) => ({
    path: `dir${index}`,
    type: "tree",
    mode: "040000",
  }));
  const body = { ...TREE, tree: [...tree, FILE, {}] };
  const stub = stubTree({ status: 200, body });
  const result = await bindRepo(stub).fetchRepoTree(HEAD_SHA);
  expect(result).toEqual({
    ok: true,
    value: { ref: HEAD_SHA, paths: ["src/Inbox.tsx"], truncated: true },
  });
});

it("refuses a redirect without forwarding reviewer credentials", async () => {
  const stub = stubGitHubFetch(({ path }) =>
    path === COMMIT_PATH
      ? {
          status: 301,
          headers: { location: "https://invalid.example/moved" },
          body: {},
        }
      : COMMIT,
  );
  const result = await bindRepo(stub).fetchRepoTree(HEAD_SHA);
  expect(result).toMatchObject(UNAVAILABLE);
  expect(stub.requests).toHaveLength(1);
});

it("keeps a tree denial on the reviewer and discards private response text", async () => {
  const stub = stubTree({ status: 403, body: { message: "private details" } });
  const result = await bindRepo(stub).fetchRepoTree(HEAD_SHA);
  expect(result).toMatchObject({
    ok: false,
    error: { code: GitHubApiErrorCodes.FORBIDDEN },
  });
  expect(JSON.stringify(result)).not.toContain("private details");
  expect(stub.requests).toHaveLength(2);
});

it.each(["commit", "tree"])(
  "rejects oversized %s bytes despite a smaller declared length",
  async (step) => {
    const headers = { "content-length": "1" };
    const padding = "é".repeat(step === "commit" ? 128 * 1024 : 1024 * 1024);
    const stub = stubGitHubFetch(({ path }) => {
      if (path === COMMIT_PATH) {
        return step === "commit"
          ? { status: 200, headers, body: { ...COMMIT.body, padding } }
          : COMMIT;
      }
      return { status: 200, headers, body: { ...TREE, padding } };
    });
    const result = await bindRepo(stub).fetchRepoTree(HEAD_SHA);
    expect(result).toMatchObject(UNAVAILABLE);
    expect(stub.requests).toHaveLength(step === "commit" ? 1 : 2);
  },
);

it(
  "ends a stalled tree read within the deadline",
  async () => {
    const stub = stubGitHubFetch(({ path }) =>
      path === COMMIT_PATH ? COMMIT : undefined,
    );
    const result = await bindRepo(stub).fetchRepoTree(HEAD_SHA);
    expect(result).toMatchObject(UNAVAILABLE);
    expect(stub.requests).toHaveLength(2);
  },
  STALL_TEST_TIMEOUT_MS,
);

it("refuses ambiguous repository coordinates before making a request", async () => {
  const stub = stubGitHubFetch(() => COMMIT);
  const github = bindReviewerGitHub(stubCredential(OLD_TOKEN, undefined), {
    log: makeLogger(),
    octokitFactory: makeOctokitFactory(stub),
  });
  const reader = github.forRepo({ owner: "acme", repo: ".." });
  expect(await reader.fetchRepoTree(HEAD_SHA)).toMatchObject(UNAVAILABLE);
  expect(stub.requests).toHaveLength(0);
});

it("keeps fake tree fixtures pinned to their repository and commit", async () => {
  const fake = makeFakeGitHub();
  fake.addRepoTree(REPO, { ref: "main", paths: ["secret"], truncated: false });
  fake.addRepoTree(REPO, { ref: HEAD_SHA, paths: ["file"], truncated: true });
  const reviewer = fake.bindReviewerGitHub(
    stubCredential(OLD_TOKEN, undefined),
    { log: makeLogger() },
  );
  const reader = reviewer.forRepo(REPO);
  expect(await reader.fetchRepoTree("main")).toMatchObject(UNAVAILABLE);
  expect(await reader.fetchRepoTree(TREE_SHA)).toMatchObject({ ok: false });
  const other = reviewer.forRepo({ owner: "acme", repo: "other" });
  expect(await other.fetchRepoTree(HEAD_SHA)).toMatchObject({ ok: false });
  expect(await reader.fetchRepoTree(HEAD_SHA)).toEqual({
    ok: true,
    value: { ref: HEAD_SHA, paths: ["file"], truncated: true },
  });
});

it("cancels a rate limited response without waiting for its body", async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    cancel() {
      cancelled = true;
    },
  });
  const reader = bindRepo({
    requests: [],
    fetch: async () =>
      new Response(body, {
        status: 403,
        headers: { "x-ratelimit-remaining": "0" },
      }),
  });
  const result = await reader.fetchRepoTree(HEAD_SHA);
  expect(result).toMatchObject({
    ok: false,
    error: { code: GitHubApiErrorCodes.RATE_LIMITED },
  });
  expect(cancelled).toBe(true);
});
