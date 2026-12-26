import type { Octokit } from "octokit";
import type { Result } from "types/utils";
import {
  mapRequestError,
  unexpectedResponseError,
  type GitHubApiError,
} from "../../errors";
import type { RepositoryRef } from "../pull-request/types";
import { createBoundedFetch } from "./request";
import {
  commitSchema,
  entrySchema,
  repoTreeInputSchema,
  treeSchema,
} from "./schemas";
import type { RepoTree } from "./types";

const MAX_COMMIT_BYTES = 256 * 1024;
const MAX_TREE_BYTES = 2 * 1024 * 1024;
const MAX_ENTRIES = 4096;
const CONTEXT = "fetch repo tree";

function parseRepoTree(
  body: unknown,
  ref: string,
  treeSha: string,
): Result<RepoTree, GitHubApiError> {
  const tree = treeSchema.safeParse(body);
  if (!tree.success || tree.data.sha !== treeSha) {
    return { ok: false, error: unexpectedResponseError(CONTEXT) };
  }

  const paths: string[] = [];
  const entries = tree.data.tree.slice(0, MAX_ENTRIES);
  for (const raw of entries) {
    const entry = entrySchema.safeParse(raw);
    if (!entry.success) {
      return { ok: false, error: unexpectedResponseError(CONTEXT) };
    }
    const regular = entry.data.type === "blob" && entry.data.mode !== "120000";
    if (regular) {
      paths.push(entry.data.path);
    }
  }
  const truncated = tree.data.truncated || tree.data.tree.length > MAX_ENTRIES;
  return { ok: true, value: { ref, paths, truncated } };
}

export async function fetchRepoTree(
  octokit: Octokit,
  { owner, repo }: RepositoryRef,
  ref: string,
  signal: AbortSignal,
): Promise<Result<RepoTree, GitHubApiError>> {
  const input = repoTreeInputSchema.safeParse({ owner, repo, ref });
  if (!input.success) {
    return { ok: false, error: unexpectedResponseError(CONTEXT) };
  }

  try {
    const request = { redirect: "error", retries: 0, signal } as const;
    const commit = await octokit.request(
      "GET /repos/{owner}/{repo}/git/commits/{commit_sha}",
      {
        owner,
        repo,
        commit_sha: ref,
        request: {
          ...request,
          fetch: createBoundedFetch(octokit, MAX_COMMIT_BYTES),
        },
      },
    );
    const parsed = commitSchema.safeParse(commit.data);
    if (!parsed.success || parsed.data.sha !== ref) {
      return { ok: false, error: unexpectedResponseError(CONTEXT) };
    }

    const treeSha = parsed.data.tree.sha;
    const response = await octokit.request(
      "GET /repos/{owner}/{repo}/git/trees/{tree_sha}",
      {
        owner,
        repo,
        tree_sha: treeSha,
        recursive: "1",
        request: {
          ...request,
          fetch: createBoundedFetch(octokit, MAX_TREE_BYTES),
        },
      },
    );
    return parseRepoTree(response.data, ref, treeSha);
  } catch (error) {
    return { ok: false, error: mapRequestError(error, CONTEXT) };
  }
}
