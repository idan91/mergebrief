// The attachments-branch write, with the App's installation token: the one
// push MergeBrief ever makes to a customer repository. The branch is an
// orphan, and every upload is one commit on its head. Octokit lets out one
// write a second for the whole App, so a branch that exists takes one write
// to the contents endpoint; the Git data endpoints take four, and make the
// orphan commit and whatever the one write did not settle. A push the
// repository refuses (a ruleset on `mergebrief/*`) surfaces as forbidden,
// which the route turns into its own wire code.
import type { Octokit } from "octokit";
import { RequestError } from "octokit";
import {
  GitHubApiErrorCodes,
  mapRequestError,
  type GitHubApiError,
} from "../errors";
import type { Result } from "types/utils";
import { HttpStatuses } from "types/http";

export interface CommitAttachmentInput {
  readonly owner: string;
  readonly repo: string;
  readonly branch: string;
  /** The file's path on the branch, `<uuid>.<ext>`; the caller minted it. */
  readonly path: string;
  readonly bytes: Uint8Array;
}

export interface AttachmentCommit {
  readonly commitSha: string;
}

export interface DeleteAttachmentBranchInput {
  readonly owner: string;
  readonly repo: string;
  readonly branch: string;
}

export interface AttachmentBranchDeletion {
  /** False when there was no branch to delete; the outcome is the same. */
  readonly existed: boolean;
}

const CONTEXT = "commit attachment";
const DELETE_CONTEXT = "delete attachment branch";
const BLOB_MODE = "100644";
/**
 * Every attempt re-reads the head, so concurrent uploads settle one per
 * attempt; four covers a burst of uploads from several composers and the
 * CLI while the branch head keeps moving under them.
 */
const MAX_COMMIT_ATTEMPTS = 4;
/** One retry after another upload moved the head; the Git data path settles a longer race. */
const MAX_ONE_WRITE_ATTEMPTS = 2;
/**
 * Octokit would replay a rule's 409 for 14 seconds, and a write whose answer
 * was lost before anyone looked whether it had landed.
 */
const NO_REPLAY = { retries: 0 } as const;
/**
 * GitHub documents every feature of the contents endpoint up to this size,
 * and names no bound for a write.
 */
export const ONE_WRITE_MAX_BYTES = 1_048_576;
/**
 * A 422 on the ref write is either a lost race (the head moved, or another
 * upload created the branch first) or the repository refusing the push
 * under a rule. Only the message tells them apart; it is tested, never
 * copied into the result.
 */
const RULE_REJECTION = /rule|protected/i;
/** GitHub answers a delete of a ref that is not there with a 422, not a 404. */
const REF_ABSENT = /does not exist/i;

// oxlint-disable-next-line typescript/consistent-type-definitions -- octokit's RequestParameters index signature accepts only an object-literal type
type RepoRef = {
  readonly owner: string;
  readonly repo: string;
  readonly ref: string;
};

function buildBranchRef(input: CommitAttachmentInput): RepoRef {
  const { owner, repo, branch } = input;
  return { owner, repo, ref: `heads/${branch}` };
}

/** The attempt lost a ref race and the caller may re-read the head. */
const REF_MOVED = "ref-moved";
type AttemptResult =
  | Result<AttachmentCommit, GitHubApiError>
  | typeof REF_MOVED;

function buildCommitMessage(path: string): string {
  return `Attach ${path}`;
}

function isRuleRejection(error: unknown): boolean {
  return (
    error instanceof RequestError &&
    error.status === HttpStatuses.UNPROCESSABLE_CONTENT &&
    RULE_REJECTION.test(error.message)
  );
}

function isRefConflict(error: unknown): boolean {
  return (
    error instanceof RequestError &&
    error.status === HttpStatuses.UNPROCESSABLE_CONTENT &&
    !RULE_REJECTION.test(error.message)
  );
}

function refusedError(context: string): GitHubApiError {
  return {
    code: GitHubApiErrorCodes.RULE_REFUSED,
    status: HttpStatuses.UNPROCESSABLE_CONTENT,
    message: `failed to ${context}: a repository rule refused it`,
  };
}

function readStatus(error: unknown): number | undefined {
  return error instanceof RequestError ? error.status : undefined;
}

/**
 * A refusal the Git data path would only meet again: a rule on the branch,
 * which the contents endpoint words as a 409 or a 422, the App's permission,
 * or a rate limit.
 */
function readOneWriteRefusal(error: unknown): GitHubApiError | undefined {
  const status = readStatus(error);
  const conflicted =
    error instanceof RequestError && status === HttpStatuses.CONFLICT;
  if (conflicted && RULE_REJECTION.test(error.message)) {
    return refusedError(CONTEXT);
  }
  if (isRuleRejection(error)) {
    return refusedError(CONTEXT);
  }
  const refused =
    status === HttpStatuses.FORBIDDEN ||
    status === HttpStatuses.TOO_MANY_REQUESTS;
  return refused ? mapRequestError(error, CONTEXT) : undefined;
}

/** The commit that put the file on the branch; absent when none did, or GitHub did not say. */
async function findCommitOfPath(
  octokit: Octokit,
  input: CommitAttachmentInput,
): Promise<AttachmentCommit | undefined> {
  const { owner, repo, branch, path } = input;
  try {
    const commits = await octokit.rest.repos.listCommits({
      owner,
      repo,
      sha: branch,
      path,
      per_page: 1,
      request: NO_REPLAY,
    });
    const commitSha = commits.data[0]?.sha;
    return commitSha === undefined ? undefined : { commitSha };
  } catch {
    return undefined;
  }
}

/**
 * One write in which GitHub builds the commit and moves the branch itself.
 * Absent when it settled nothing, for the Git data path to take over: the
 * same path and bytes again leave one file on the branch, never two.
 */
async function commitInOneWrite(
  octokit: Octokit,
  input: CommitAttachmentInput,
): Promise<Result<AttachmentCommit, GitHubApiError> | undefined> {
  const { owner, repo, branch, path } = input;
  const content = Buffer.from(input.bytes).toString("base64");

  for (let attempt = 0; attempt < MAX_ONE_WRITE_ATTEMPTS; attempt += 1) {
    try {
      // Sequential on purpose: the second attempt follows the first one's lost race.
      const written = await octokit.rest.repos.createOrUpdateFileContents({
        owner,
        repo,
        branch,
        path,
        message: buildCommitMessage(path),
        content,
        request: NO_REPLAY,
      });
      const commitSha = written.data.commit.sha;
      if (commitSha !== undefined) {
        return { ok: true, value: { commitSha } };
      }
      break;
    } catch (error) {
      const refusal = readOneWriteRefusal(error);
      if (refusal !== undefined) {
        return { ok: false, error: refusal };
      }
      if (readStatus(error) !== HttpStatuses.CONFLICT) {
        break;
      }
    }
  }

  const landed = await findCommitOfPath(octokit, input);
  return landed === undefined ? undefined : { ok: true, value: landed };
}

/** The branch head: its commit and, for the tree to build on, that commit's tree. */
interface BranchHead {
  readonly commitSha: string;
  readonly treeSha: string;
}

/** The commit the branch points at, or undefined when the branch does not exist yet. */
async function readBranchCommit(
  octokit: Octokit,
  target: RepoRef,
): Promise<Result<string | undefined, GitHubApiError>> {
  try {
    const ref = await octokit.rest.git.getRef(target);
    return { ok: true, value: ref.data.object.sha };
  } catch (error) {
    if (readStatus(error) === HttpStatuses.NOT_FOUND) {
      return { ok: true, value: undefined };
    }
    return { ok: false, error: mapRequestError(error, CONTEXT) };
  }
}

/** The branch head, or undefined when the branch does not exist yet. */
async function readHead(
  octokit: Octokit,
  target: RepoRef,
): Promise<Result<BranchHead | undefined, GitHubApiError>> {
  const branchCommit = await readBranchCommit(octokit, target);
  if (!branchCommit.ok) {
    return branchCommit;
  }
  const commitSha = branchCommit.value;
  if (commitSha === undefined) {
    return { ok: true, value: undefined };
  }
  try {
    const commit = await octokit.rest.git.getCommit({
      owner: target.owner,
      repo: target.repo,
      commit_sha: commitSha,
    });
    return { ok: true, value: { commitSha, treeSha: commit.data.tree.sha } };
  } catch (error) {
    if (
      error instanceof RequestError &&
      error.status === HttpStatuses.NOT_FOUND
    ) {
      return { ok: true, value: undefined };
    }
    return { ok: false, error: mapRequestError(error, CONTEXT) };
  }
}

async function writeCommit(
  octokit: Octokit,
  input: CommitAttachmentInput,
  blobSha: string,
  head: BranchHead | undefined,
): Promise<string> {
  const { owner, repo, path } = input;
  const treeInput: Parameters<typeof octokit.rest.git.createTree>[0] = {
    owner,
    repo,
    tree: [{ path, mode: BLOB_MODE, type: "blob", sha: blobSha }],
  };
  if (head !== undefined) {
    treeInput.base_tree = head.treeSha;
  }
  const tree = await octokit.rest.git.createTree(treeInput);
  const commit = await octokit.rest.git.createCommit({
    owner,
    repo,
    message: buildCommitMessage(path),
    tree: tree.data.sha,
    parents: head === undefined ? [] : [head.commitSha],
  });
  return commit.data.sha;
}

async function moveRef(
  octokit: Octokit,
  input: CommitAttachmentInput,
  head: BranchHead | undefined,
  commitSha: string,
): Promise<void> {
  const { owner, repo, branch } = input;
  if (head === undefined) {
    await octokit.rest.git.createRef({
      owner,
      repo,
      ref: `refs/heads/${branch}`,
      sha: commitSha,
    });
    return;
  }
  await octokit.rest.git.updateRef({
    owner,
    repo,
    ref: `heads/${branch}`,
    sha: commitSha,
    force: false,
  });
}

async function attemptCommit(
  octokit: Octokit,
  input: CommitAttachmentInput,
  blobSha: string,
  head: BranchHead | undefined,
): Promise<AttemptResult> {
  let commitSha: string;
  try {
    commitSha = await writeCommit(octokit, input, blobSha, head);
  } catch (error) {
    return { ok: false, error: mapRequestError(error, CONTEXT) };
  }

  // Only the ref move can lose a race; a 422 from the tree or commit call is
  // a bad request and is reported as one.
  try {
    await moveRef(octokit, input, head, commitSha);
    return { ok: true, value: { commitSha } };
  } catch (error) {
    if (isRuleRejection(error)) {
      return { ok: false, error: refusedError(CONTEXT) };
    }
    if (isRefConflict(error)) {
      return REF_MOVED;
    }
    return { ok: false, error: mapRequestError(error, CONTEXT) };
  }
}

/**
 * The Git data path. The blob is written once; the tree, commit and ref move
 * are re-run, a bounded number of times, whenever another upload moved the
 * head in between, so concurrent uploads land as one commit each rather than
 * one lost one.
 */
async function commitThroughGitData(
  octokit: Octokit,
  input: CommitAttachmentInput,
  known: { readonly branchAbsent: boolean } = { branchAbsent: false },
): Promise<Result<AttachmentCommit, GitHubApiError>> {
  const { owner, repo } = input;
  const target = buildBranchRef(input);

  let blobSha: string;
  try {
    const blob = await octokit.rest.git.createBlob({
      owner,
      repo,
      content: Buffer.from(input.bytes).toString("base64"),
      encoding: "base64",
    });
    blobSha = blob.data.sha;
  } catch (error) {
    return { ok: false, error: mapRequestError(error, CONTEXT) };
  }

  for (let attempt = 0; attempt < MAX_COMMIT_ATTEMPTS; attempt += 1) {
    // Sequential on purpose: each attempt builds on the head the last one lost to.
    let head: BranchHead | undefined;
    const headUnknown = attempt > 0 || !known.branchAbsent;
    if (headUnknown) {
      const read = await readHead(octokit, target);
      if (!read.ok) {
        return read;
      }
      head = read.value;
    }
    const outcome = await attemptCommit(octokit, input, blobSha, head);
    if (outcome !== REF_MOVED) {
      return outcome;
    }
  }
  return {
    ok: false,
    error: {
      code: GitHubApiErrorCodes.REQUEST_FAILED,
      status: HttpStatuses.UNPROCESSABLE_CONTENT,
      message: `failed to ${CONTEXT}: the branch head kept moving`,
    },
  };
}

/** Commit one file to the branch, creating the branch on a repository's first upload. */
export async function commitAttachment(
  octokit: Octokit,
  input: CommitAttachmentInput,
): Promise<Result<AttachmentCommit, GitHubApiError>> {
  if (input.bytes.byteLength > ONE_WRITE_MAX_BYTES) {
    return commitThroughGitData(octokit, input);
  }
  const branchCommit = await readBranchCommit(octokit, buildBranchRef(input));
  if (!branchCommit.ok) {
    return branchCommit;
  }
  if (branchCommit.value === undefined) {
    return commitThroughGitData(octokit, input, { branchAbsent: true });
  }
  const settled = await commitInOneWrite(octokit, input);
  return settled ?? commitThroughGitData(octokit, input);
}

function isRefAbsent(error: unknown): boolean {
  return (
    error instanceof RequestError &&
    error.status === HttpStatuses.UNPROCESSABLE_CONTENT &&
    REF_ABSENT.test(error.message)
  );
}

/**
 * Delete the branch outright. Every attachment on it becomes a broken image
 * in the comments that embed one; that consequence is the caller's to
 * confirm. A branch that does not exist is already the requested state; a
 * 404 is the repository itself out of the App's sight and stays an error.
 */
export async function deleteAttachmentBranch(
  octokit: Octokit,
  input: DeleteAttachmentBranchInput,
): Promise<Result<AttachmentBranchDeletion, GitHubApiError>> {
  const { owner, repo, branch } = input;
  try {
    await octokit.rest.git.deleteRef({ owner, repo, ref: `heads/${branch}` });
    return { ok: true, value: { existed: true } };
  } catch (error) {
    if (isRefAbsent(error)) {
      return { ok: true, value: { existed: false } };
    }
    if (isRuleRejection(error)) {
      return { ok: false, error: refusedError(DELETE_CONTEXT) };
    }
    return { ok: false, error: mapRequestError(error, DELETE_CONTEXT) };
  }
}
