import { isDeepStrictEqual } from "node:util";
import { RequestError, type Octokit } from "octokit";
import type { OpenPullRequest } from "brief-core/pr-stack";
import { HttpStatuses } from "types/http";
import type { Result } from "types/utils";
import {
  mapRequestError,
  unexpectedResponseError,
  type GitHubApiError,
} from "../../errors";
import { parseOpenPullRequests } from "./index";
import type { RepositoryRef } from "./types";

const OPEN_PULLS_PAGE_SIZE = 100;
const CONTEXT = "list open pull requests";
/**
 * How long tags are trusted between two reads in full. A list GitHub wrongly
 * calls unchanged is served no longer than this.
 */
const FULL_READ_INTERVAL_MS = 5 * 60 * 1000;

/** One page of a repository's open pull requests, as GitHub last answered it. */
interface OpenPullPage {
  readonly etag: string | undefined;
  readonly mayHaveNext: boolean;
  readonly open: readonly OpenPullRequest[];
}

/**
 * One viewer's pages, refilled by each read. A page is served again only when
 * GitHub answers that viewer's own token that it has not changed.
 */
export interface HeldOpenPulls {
  pages: readonly OpenPullPage[];
  /** Epoch ms of the last read that sent no tag. */
  readInFullAt: number;
  /** GitHub gave two different pages one tag, so its tags prove nothing. */
  hasFalseTag: boolean;
}

/** Nothing held yet, so the first read asks for everything. */
export function createHeldOpenPulls(): HeldOpenPulls {
  return { pages: [], readInFullAt: 0, hasFalseTag: false };
}

function isUnchanged(error: unknown): error is RequestError {
  return (
    error instanceof RequestError && error.status === HttpStatuses.NOT_MODIFIED
  );
}

function namesNextPage(link: string | undefined): boolean {
  return link?.includes('rel="next"') ?? false;
}

function isFalseTag(known: OpenPullPage | undefined, page: OpenPullPage) {
  const isSameTag = known?.etag !== undefined && known.etag === page.etag;
  return isSameTag && !isDeepStrictEqual(known.open, page.open);
}

async function readOpenPullPage(
  octokit: Octokit,
  repo: RepositoryRef,
  page: number,
  known: OpenPullPage | undefined,
): Promise<OpenPullPage | undefined> {
  const tag = known?.etag;
  try {
    const response = await octokit.rest.pulls.list({
      owner: repo.owner,
      repo: repo.repo,
      state: "open",
      per_page: OPEN_PULLS_PAGE_SIZE,
      page,
      headers: tag === undefined ? {} : { "if-none-match": tag },
    });
    const open = parseOpenPullRequests(response.data);
    if (open === undefined) {
      return undefined;
    }
    // A full last page can gain a next one without changing itself.
    const isFull = response.data.length >= OPEN_PULLS_PAGE_SIZE;
    const isFollowed = namesNextPage(response.headers.link);
    return {
      etag: response.headers.etag,
      mayHaveNext: isFull || isFollowed,
      open,
    };
  } catch (error) {
    const isServedHeld = tag !== undefined && known !== undefined;
    if (isServedHeld && isUnchanged(error)) {
      const isFollowed = namesNextPage(error.response?.headers.link);
      return { ...known, mayHaveNext: known.mayHaveNext || isFollowed };
    }
    throw error;
  }
}

/** Every page in order; `undefined` when one is off shape. */
async function readOpenPullPages(
  octokit: Octokit,
  repo: RepositoryRef,
  known: readonly OpenPullPage[],
): Promise<readonly OpenPullPage[] | undefined> {
  const pages: OpenPullPage[] = [];
  let mayHaveNext = true;
  while (mayHaveNext) {
    const at = pages.length;
    const page = await readOpenPullPage(octokit, repo, at + 1, known[at]);
    if (page === undefined) {
      return undefined;
    }
    pages.push(page);
    mayHaveNext = page.mayHaveNext;
  }
  return pages;
}

/**
 * The open list, asking of each page in `held` only whether it changed, and
 * every few minutes for all of it, which also checks the tags in between.
 * `held` is refilled once the whole list is read, and kept as it was on a
 * failure.
 */
export async function refreshOpenPullRequests(
  octokit: Octokit,
  repo: RepositoryRef,
  held: HeldOpenPulls,
): Promise<Result<OpenPullRequest[], GitHubApiError>> {
  const askedAt = Date.now();
  const isInFull = askedAt - held.readInFullAt >= FULL_READ_INTERVAL_MS;
  try {
    const known = isInFull ? [] : held.pages;
    const pages = await readOpenPullPages(octokit, repo, known);
    if (pages === undefined) {
      return { ok: false, error: unexpectedResponseError(CONTEXT) };
    }
    const isFalse = pages.some((page, at) => isFalseTag(held.pages[at], page));
    held.hasFalseTag ||= isFalse;
    held.readInFullAt = isInFull ? askedAt : held.readInFullAt;
    held.pages = pages;
    return { ok: true, value: pages.flatMap((page) => page.open) };
  } catch (error) {
    return { ok: false, error: mapRequestError(error, CONTEXT) };
  }
}
