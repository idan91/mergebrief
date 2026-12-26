// The attachments-branch write: an orphan branch on first upload, one commit
// per file after that in one write, the Git data path for what that write
// did not settle, a lost race retried a bounded number of times, and a
// refused push surfacing as forbidden. REST is stubbed at the `octokit.rest`
// seam.
import { RequestError, type Octokit } from "octokit";
import { describe, expect, it, vi } from "vitest";
import { GitHubApiErrorCodes } from "../src/errors";
import {
  commitAttachment,
  deleteAttachmentBranch,
  ONE_WRITE_MAX_BYTES,
} from "../src/operations/attachment-branch";
import { LEAKED_TOKEN } from "./fixtures/graphql-error";

const INPUT = {
  owner: "o",
  repo: "r",
  branch: "mergebrief/attachments",
  path: "3e5dffc4-bd05-4a01-98e8-1c519ba4cf00.png",
  bytes: new Uint8Array([137, 80, 78, 71]),
} as const;

interface GitStub {
  readonly getRef: ReturnType<typeof vi.fn>;
  readonly getCommit: ReturnType<typeof vi.fn>;
  readonly deleteRef: ReturnType<typeof vi.fn>;
  readonly createBlob: ReturnType<typeof vi.fn>;
  readonly createTree: ReturnType<typeof vi.fn>;
  readonly createCommit: ReturnType<typeof vi.fn>;
  readonly createRef: ReturnType<typeof vi.fn>;
  readonly updateRef: ReturnType<typeof vi.fn>;
}

interface ReposStub {
  readonly createOrUpdateFileContents: ReturnType<typeof vi.fn>;
  readonly listCommits: ReturnType<typeof vi.fn>;
}

/** Past the size one write takes, so it goes through the Git data endpoints. */
const LARGE_INPUT = {
  ...INPUT,
  bytes: new Uint8Array(ONE_WRITE_MAX_BYTES + 1),
};

function makeRequestError(status: number, message = `status ${status}`) {
  return new RequestError(message, status, {
    request: {
      method: "POST",
      url: "https://api.github.com",
      headers: { authorization: `token ${LEAKED_TOKEN}` },
    },
    response: { status, url: "https://api.github.com", headers: {}, data: {} },
  });
}

function stubGit(
  overrides: Partial<GitStub> = {},
  reposOverrides: Partial<ReposStub> = {},
): {
  octokit: Octokit;
  git: GitStub;
  repos: ReposStub;
} {
  const git: GitStub = {
    getRef: vi.fn().mockResolvedValue({ data: { object: { sha: "head1" } } }),
    // The head commit's tree is named after the commit, so a pin can tell
    // which head a tree was built on.
    getCommit: vi.fn(async ({ commit_sha }: { commit_sha: string }) => ({
      data: { tree: { sha: `tree-of-${commit_sha}` } },
    })),
    deleteRef: vi.fn().mockResolvedValue({ data: {} }),
    createBlob: vi.fn().mockResolvedValue({ data: { sha: "blob1" } }),
    createTree: vi.fn().mockResolvedValue({ data: { sha: "tree1" } }),
    createCommit: vi.fn().mockResolvedValue({
      data: { sha: "commit1", tree: { sha: "tree1" } },
    }),
    createRef: vi.fn().mockResolvedValue({ data: {} }),
    updateRef: vi.fn().mockResolvedValue({ data: {} }),
    ...overrides,
  };
  const repos: ReposStub = {
    createOrUpdateFileContents: vi
      .fn()
      .mockResolvedValue({ data: { commit: { sha: "written1" } } }),
    listCommits: vi.fn().mockResolvedValue({ data: [] }),
    ...reposOverrides,
  };
  const stub = { rest: { git, repos } };
  return { octokit: stub as unknown as Octokit, git, repos };
}

describe("commitAttachment on a branch that exists", () => {
  function countGitWrites(git: GitStub): number {
    const writes = [
      git.createBlob,
      git.createTree,
      git.createCommit,
      git.createRef,
      git.updateRef,
    ];
    return writes.reduce((sum, write) => sum + write.mock.calls.length, 0);
  }

  it("commits the file in one write, authored as today", async () => {
    const { octokit, git, repos } = stubGit();

    const result = await commitAttachment(octokit, INPUT);

    expect(result).toEqual({ ok: true, value: { commitSha: "written1" } });
    // No author and no committer: GitHub names the App, as it does for a Git
    // data commit without them.
    expect(repos.createOrUpdateFileContents.mock.calls).toEqual([
      [
        {
          owner: "o",
          repo: "r",
          branch: "mergebrief/attachments",
          path: INPUT.path,
          message: `Attach ${INPUT.path}`,
          content: Buffer.from(INPUT.bytes).toString("base64"),
          request: { retries: 0 },
        },
      ],
    ]);
    expect(countGitWrites(git)).toBe(0);
  });

  it("takes a file up to the size bound, and no larger one", async () => {
    const atBound = stubGit();
    const pastBound = stubGit();

    await commitAttachment(atBound.octokit, {
      ...INPUT,
      bytes: new Uint8Array(ONE_WRITE_MAX_BYTES),
    });
    const past = await commitAttachment(pastBound.octokit, LARGE_INPUT);

    // One read of the ref, after the blob, as before.
    expect(pastBound.git.getRef).toHaveBeenCalledTimes(1);
    expect(countGitWrites(atBound.git)).toBe(0);
    expect(past).toEqual({ ok: true, value: { commitSha: "commit1" } });
    expect(pastBound.repos.createOrUpdateFileContents).not.toHaveBeenCalled();
  });

  it("writes again after another upload moved the head", async () => {
    const { octokit, git, repos } = stubGit(
      {},
      {
        createOrUpdateFileContents: vi
          .fn()
          .mockRejectedValueOnce(makeRequestError(409, "is at a1 but expected"))
          .mockResolvedValueOnce({ data: { commit: { sha: "written2" } } }),
      },
    );

    const result = await commitAttachment(octokit, INPUT);

    expect(result).toEqual({ ok: true, value: { commitSha: "written2" } });
    expect(repos.createOrUpdateFileContents).toHaveBeenCalledTimes(2);
    expect(countGitWrites(git)).toBe(0);
  });

  it("lands two uploads made at once", async () => {
    let head = 0;
    let settling = false;
    const landed: string[] = [];
    const write = vi.fn(async ({ path }: { path: string }) => {
      if (settling) {
        throw makeRequestError(409, "is at a1 but expected a0");
      }
      settling = true;
      await Promise.resolve();
      settling = false;
      head += 1;
      landed.push(path);
      return { data: { commit: { sha: `head${String(head)}` } } };
    });
    const { octokit } = stubGit({}, { createOrUpdateFileContents: write });

    const results = await Promise.all([
      commitAttachment(octokit, INPUT),
      commitAttachment(octokit, { ...INPUT, path: "second.png" }),
    ]);

    expect(results.map((result) => result.ok)).toEqual([true, true]);
    expect(landed.toSorted()).toEqual([INPUT.path, "second.png"].toSorted());
  });

  it("hands a race it keeps losing to the Git data path", async () => {
    const { octokit, git, repos } = stubGit(
      {},
      {
        createOrUpdateFileContents: vi
          .fn()
          .mockRejectedValue(makeRequestError(409, "is at a1 but expected")),
      },
    );

    const result = await commitAttachment(octokit, INPUT);

    expect(result).toEqual({ ok: true, value: { commitSha: "commit1" } });
    expect(repos.createOrUpdateFileContents).toHaveBeenCalledTimes(2);
    expect(git.updateRef).toHaveBeenCalledTimes(1);
  });

  it("finds a write that landed though its answer was lost", async () => {
    const { octokit, git, repos } = stubGit(
      {},
      {
        createOrUpdateFileContents: vi
          .fn()
          .mockRejectedValue(makeRequestError(502)),
        listCommits: vi.fn().mockResolvedValue({ data: [{ sha: "landed1" }] }),
      },
    );

    const result = await commitAttachment(octokit, INPUT);

    expect(result).toEqual({ ok: true, value: { commitSha: "landed1" } });
    expect(repos.listCommits.mock.calls[0]?.[0]).toMatchObject({
      sha: "mergebrief/attachments",
      path: INPUT.path,
    });
    expect(repos.createOrUpdateFileContents).toHaveBeenCalledTimes(1);
    expect(countGitWrites(git)).toBe(0);
  });

  it.each([
    ["a lost answer", 502],
    ["a branch deleted since", 404],
    ["a write GitHub will not take", 422],
  ])("writes the same path the other way after %s", async (_case, status) => {
    const { octokit, git } = stubGit(
      {},
      {
        createOrUpdateFileContents: vi
          .fn()
          .mockRejectedValue(makeRequestError(status)),
        listCommits: vi.fn().mockRejectedValue(makeRequestError(502)),
      },
    );

    const result = await commitAttachment(octokit, INPUT);

    expect(result).toEqual({ ok: true, value: { commitSha: "commit1" } });
    expect(git.createTree.mock.calls[0]?.[0]).toMatchObject({
      tree: [{ path: INPUT.path }],
    });
  });

  it.each([
    ["a rule, as a 409", 409, "Repository rule violations found", 1],
    ["a rule, as a 422", 422, "Repository rule violations found", 1],
    ["a rule in words nobody knows", 409, "Not today", 2],
    ["a permission the App lacks", 403, "Resource not accessible", 1],
    ["a refusal of the token", 401, "Bad credentials", 1],
    ["a status nobody expects", 418, "I am a teapot", 1],
  ])("lets the Git data path answer %s", async (_case, status, text, tries) => {
    const refuseWrite = makeRequestError(status, text);
    const refuseRef = makeRequestError(422, "Repository rule violations found");
    const updateRef = vi.fn().mockRejectedValue(refuseRef);
    const { octokit, git, repos } = stubGit(
      { updateRef },
      { createOrUpdateFileContents: vi.fn().mockRejectedValue(refuseWrite) },
    );
    const { octokit: gitDataOctokit } = stubGit({
      updateRef: vi.fn().mockRejectedValue(refuseRef),
    });

    const result = await commitAttachment(octokit, INPUT);
    const throughGitData = await commitAttachment(gitDataOctokit, LARGE_INPUT);

    expect(result).toEqual(throughGitData);
    expect(result).toMatchObject({
      ok: false,
      error: { code: GitHubApiErrorCodes.RULE_REFUSED },
    });
    expect(repos.createOrUpdateFileContents).toHaveBeenCalledTimes(tries);
    // The Git data path runs once: blob, tree, commit, ref.
    expect(countGitWrites(git)).toBe(4);
  });

  it("lands a file one write is refused and the Git data path is not", async () => {
    const { octokit } = stubGit(
      {},
      {
        createOrUpdateFileContents: vi
          .fn()
          .mockRejectedValue(
            makeRequestError(409, "Repository rule violations found"),
          ),
      },
    );

    const result = await commitAttachment(octokit, INPUT);

    expect(result).toEqual({ ok: true, value: { commitSha: "commit1" } });
  });

  it.each([
    ["429", 429, "Too many requests"],
    ["403", 403, "You have exceeded a secondary rate limit"],
  ])("sends nothing more after a %s rate limit", async (_c, status, text) => {
    const { octokit, git, repos } = stubGit(
      {},
      {
        createOrUpdateFileContents: vi
          .fn()
          .mockRejectedValue(makeRequestError(status, text)),
      },
    );
    const { octokit: gitDataOctokit } = stubGit({
      createBlob: vi.fn().mockRejectedValue(makeRequestError(status, text)),
    });

    const result = await commitAttachment(octokit, INPUT);
    const throughGitData = await commitAttachment(gitDataOctokit, LARGE_INPUT);

    expect(result).toEqual(throughGitData);
    expect(result).toMatchObject({
      ok: false,
      error: { code: GitHubApiErrorCodes.RATE_LIMITED },
    });
    expect(JSON.stringify(result)).not.toContain(LEAKED_TOKEN);
    expect(repos.listCommits).not.toHaveBeenCalled();
    expect(countGitWrites(git)).toBe(0);
  });

  it("reports an unreadable branch without writing", async () => {
    const { octokit, git, repos } = stubGit({
      getRef: vi.fn().mockRejectedValue(makeRequestError(403)),
    });

    const result = await commitAttachment(octokit, INPUT);

    expect(result).toMatchObject({
      ok: false,
      error: { code: GitHubApiErrorCodes.FORBIDDEN },
    });
    expect(repos.createOrUpdateFileContents).not.toHaveBeenCalled();
    expect(countGitWrites(git)).toBe(0);
  });
});

describe("commitAttachment through the Git data endpoints", () => {
  it("creates an orphan branch when the ref is absent", async () => {
    const { octokit, git, repos } = stubGit({
      getRef: vi.fn().mockRejectedValue(makeRequestError(404)),
    });

    const result = await commitAttachment(octokit, INPUT);

    expect(result).toEqual({ ok: true, value: { commitSha: "commit1" } });
    expect(git.createBlob.mock.calls[0]?.[0]).toMatchObject({
      owner: "o",
      repo: "r",
      encoding: "base64",
      content: Buffer.from(INPUT.bytes).toString("base64"),
    });
    const tree = git.createTree.mock.calls[0]?.[0];
    expect(tree).toMatchObject({
      tree: [{ path: INPUT.path, mode: "100644", type: "blob", sha: "blob1" }],
    });
    expect(tree).not.toHaveProperty("base_tree");
    expect(git.createCommit.mock.calls[0]?.[0]).toMatchObject({
      tree: "tree1",
      parents: [],
    });
    expect(git.createRef.mock.calls[0]?.[0]).toMatchObject({
      ref: "refs/heads/mergebrief/attachments",
      sha: "commit1",
    });
    expect(git.updateRef).not.toHaveBeenCalled();
    // A first upload costs what it did: one read, four writes.
    expect(git.getRef).toHaveBeenCalledTimes(1);
    expect(repos.createOrUpdateFileContents).not.toHaveBeenCalled();
  });

  it("appends one commit on the head when the ref exists", async () => {
    const { octokit, git } = stubGit({
      getRef: vi.fn().mockResolvedValue({
        data: { object: { sha: "head1" } },
      }),
    });
    git.createCommit.mockResolvedValueOnce({
      data: { sha: "commit2", tree: { sha: "tree2" } },
    });

    const result = await commitAttachment(octokit, LARGE_INPUT);

    expect(result).toEqual({ ok: true, value: { commitSha: "commit2" } });
    expect(git.getRef.mock.calls[0]?.[0]).toMatchObject({
      ref: "heads/mergebrief/attachments",
    });
    expect(git.getCommit.mock.calls[0]?.[0]).toMatchObject({
      commit_sha: "head1",
    });
    expect(git.createTree.mock.calls[0]?.[0]).toMatchObject({
      base_tree: "tree-of-head1",
    });
    expect(git.createCommit.mock.calls[0]?.[0]).toMatchObject({
      parents: ["head1"],
    });
    expect(git.updateRef.mock.calls[0]?.[0]).toMatchObject({
      ref: "heads/mergebrief/attachments",
      sha: "commit2",
      force: false,
    });
    expect(git.createRef).not.toHaveBeenCalled();
  });

  it("re-reads the head and retries when the ref moved", async () => {
    const { octokit, git } = stubGit({
      getRef: vi
        .fn()
        .mockResolvedValueOnce({ data: { object: { sha: "head1" } } })
        .mockResolvedValueOnce({ data: { object: { sha: "head2" } } }),
      updateRef: vi
        .fn()
        .mockRejectedValueOnce(
          makeRequestError(422, "Update is not a fast forward"),
        )
        .mockResolvedValueOnce({ data: {} }),
    });

    const result = await commitAttachment(octokit, LARGE_INPUT);

    expect(result.ok).toBe(true);
    expect(git.createBlob).toHaveBeenCalledTimes(1);
    expect(git.createTree).toHaveBeenCalledTimes(2);
    expect(git.createTree.mock.calls[1]?.[0]).toMatchObject({
      base_tree: "tree-of-head2",
    });
    expect(git.updateRef).toHaveBeenCalledTimes(2);
  });

  it("appends after a lost race to create the branch", async () => {
    const { octokit, git } = stubGit({
      getRef: vi
        .fn()
        .mockRejectedValueOnce(makeRequestError(404))
        .mockResolvedValueOnce({ data: { object: { sha: "head1" } } }),
      createRef: vi
        .fn()
        .mockRejectedValueOnce(
          makeRequestError(422, "Reference already exists"),
        ),
    });

    const result = await commitAttachment(octokit, LARGE_INPUT);

    expect(result.ok).toBe(true);
    expect(git.createRef).toHaveBeenCalledTimes(1);
    expect(git.updateRef).toHaveBeenCalledTimes(1);
    expect(git.createCommit.mock.calls[1]?.[0]).toMatchObject({
      parents: ["head1"],
    });
  });

  it("gives up once the attempts run out", async () => {
    const { octokit, git } = stubGit({
      updateRef: vi
        .fn()
        .mockRejectedValue(
          makeRequestError(422, "Update is not a fast forward"),
        ),
    });

    const result = await commitAttachment(octokit, LARGE_INPUT);

    expect(git.updateRef).toHaveBeenCalledTimes(4);

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.REQUEST_FAILED);
  });

  it("surfaces a push the App may not make as forbidden", async () => {
    const { octokit } = stubGit({
      updateRef: vi.fn().mockRejectedValue(makeRequestError(403)),
    });

    const result = await commitAttachment(octokit, LARGE_INPUT);

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.FORBIDDEN);
    expect(result.error.status).toBe(403);
  });

  it("reads a ruleset rejection as a rule refusal", async () => {
    const { octokit, git } = stubGit({
      updateRef: vi
        .fn()
        .mockRejectedValue(
          makeRequestError(422, "Repository rule violations found"),
        ),
    });

    const result = await commitAttachment(octokit, LARGE_INPUT);

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.RULE_REFUSED);
    expect(git.updateRef).toHaveBeenCalledTimes(1);
  });

  it("reports a rejected tree as a failure without retrying", async () => {
    const { octokit, git } = stubGit({
      createTree: vi.fn().mockRejectedValue(makeRequestError(422, "bad tree")),
    });

    const result = await commitAttachment(octokit, LARGE_INPUT);

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.REQUEST_FAILED);
    expect(result.error.message).not.toContain("moving");
    expect(git.getRef).toHaveBeenCalledTimes(1);
  });

  it("never carries the token or upstream text in an error", async () => {
    const { octokit } = stubGit({
      createBlob: vi.fn().mockRejectedValue(makeRequestError(500)),
    });

    const result = await commitAttachment(octokit, LARGE_INPUT);

    expect(JSON.stringify(result)).not.toContain(LEAKED_TOKEN);
    expect(result.ok).toBe(false);
  });
});

describe("deleteAttachmentBranch", () => {
  const TARGET = { owner: "o", repo: "r", branch: "mergebrief/attachments" };

  it("deletes the branch ref", async () => {
    const { octokit, git } = stubGit();

    const result = await deleteAttachmentBranch(octokit, TARGET);

    expect(result).toEqual({ ok: true, value: { existed: true } });
    expect(git.deleteRef).toHaveBeenCalledWith({
      owner: "o",
      repo: "r",
      ref: "heads/mergebrief/attachments",
    });
  });

  it("treats a missing branch as already deleted", async () => {
    const { octokit } = stubGit({
      deleteRef: vi
        .fn()
        .mockRejectedValue(makeRequestError(422, "Reference does not exist")),
    });

    const result = await deleteAttachmentBranch(octokit, TARGET);

    expect(result).toEqual({ ok: true, value: { existed: false } });
  });

  it("reads a rule refusing the delete as a rule refusal", async () => {
    const { octokit } = stubGit({
      deleteRef: vi
        .fn()
        .mockRejectedValue(
          makeRequestError(422, "Cannot delete this protected branch"),
        ),
    });

    const result = await deleteAttachmentBranch(octokit, TARGET);

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.RULE_REFUSED);
  });

  it("surfaces a refused delete as forbidden without the token", async () => {
    const { octokit } = stubGit({
      deleteRef: vi.fn().mockRejectedValue(makeRequestError(403)),
    });

    const result = await deleteAttachmentBranch(octokit, TARGET);

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.code).toBe(GitHubApiErrorCodes.FORBIDDEN);
    expect(JSON.stringify(result.error)).not.toContain(LEAKED_TOKEN);
  });
});
