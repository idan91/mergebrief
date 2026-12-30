// The pending review's REST lifecycle around a submit: find the viewer's
// stale one, delete one that will never be submitted. GitHub allows one
// PENDING review per user per PR, and shows a pending review only to its
// author, so with the viewer's own token any PENDING entry in the list is
// theirs.
import type { Octokit } from "octokit";
import { RequestError } from "octokit";
import { z } from "zod/v4";
import {
  mapGraphqlErrorWithWait,
  mapRequestError,
  unexpectedResponseError,
  type GitHubApiError,
} from "../errors";
import { HttpStatuses, type Mutable, type Result } from "types";
import {
  PullRequestReviewStates,
  type PendingReview,
  type PullRequestReviewState,
} from "./review";
import { readReviewList } from "./review-list";

export interface PullRequestReviewRef {
  readonly owner: string;
  readonly repo: string;
  readonly prNumber: number;
}

export interface DeletePendingPullRequestReviewInput extends PullRequestReviewRef {
  readonly reviewId: bigint;
}

const reviewListEntrySchema = z.object({
  id: z.number(),
  node_id: z.string(),
  state: z.string(),
});

/**
 * The viewer's pending review on a PR, `undefined` when there is none. Only
 * the create-review 422 path calls this, to clear a pending review a
 * previous request left behind.
 */
export async function findPendingPullRequestReview(
  octokit: Octokit,
  ref: PullRequestReviewRef,
): Promise<Result<PendingReview | undefined, GitHubApiError>> {
  const context = "find pending pull request review";
  const listed = await readReviewList(octokit, ref, context);
  if (!listed.ok) {
    return listed;
  }

  for (const entry of listed.value) {
    const parsed = reviewListEntrySchema.safeParse(entry);
    if (
      !parsed.success ||
      parsed.data.state !== PullRequestReviewStates.PENDING
    ) {
      continue;
    }
    // JSON.parse rounds ints past 2^53 before we see them.
    if (!Number.isSafeInteger(parsed.data.id)) {
      return { ok: false, error: unexpectedResponseError(context) };
    }
    return {
      ok: true,
      value: {
        reviewId: BigInt(parsed.data.id),
        reviewNodeId: parsed.data.node_id,
      },
    };
  }
  return { ok: true, value: undefined };
}

/**
 * Whether the review with this id is listed in a state other than PENDING:
 * the proof a submit whose acknowledgement was lost still published it. A
 * review missing from the list was deleted, never published.
 */
export async function hasPullRequestReviewPublished(
  octokit: Octokit,
  input: DeletePendingPullRequestReviewInput,
): Promise<Result<boolean, GitHubApiError>> {
  const context = "check pull request review state";
  const listed = await readReviewList(octokit, input, context);
  if (!listed.ok) {
    return listed;
  }

  const reviewId = Number(input.reviewId);
  const published = listed.value.some((entry) => {
    const parsed = reviewListEntrySchema.safeParse(entry);
    return (
      parsed.success &&
      parsed.data.id === reviewId &&
      parsed.data.state !== PullRequestReviewStates.PENDING
    );
  });
  return { ok: true, value: published };
}

export interface ListReviewsByAuthorInput extends PullRequestReviewRef {
  readonly authorId: bigint;
}

/** One of the author's reviews; a pending one carries no `submittedAt`. */
export interface AuthoredReview {
  readonly reviewId: bigint;
  readonly state: PullRequestReviewState;
  readonly body: string;
  readonly submittedAt?: Date;
  readonly commitId?: string;
}

const authoredReviewListSchema = z.array(
  z.object({
    id: z.number().refine(Number.isSafeInteger),
    state: z.enum(PullRequestReviewStates),
    body: z.string().nullish(),
    user: z.object({ id: z.number().refine(Number.isSafeInteger) }).nullish(),
    commit_id: z.string().nullish(),
    submitted_at: z.iso.datetime({ offset: true }).nullish(),
  }),
);

type AuthoredReviewEntry = z.infer<typeof authoredReviewListSchema>[number];

function shapeAuthoredReview(entry: AuthoredReviewEntry): AuthoredReview {
  const review: Mutable<AuthoredReview> = {
    reviewId: BigInt(entry.id),
    state: entry.state,
    body: entry.body ?? "",
  };
  if (typeof entry.commit_id === "string") {
    review.commitId = entry.commit_id;
  }
  if (typeof entry.submitted_at === "string") {
    review.submittedAt = new Date(entry.submitted_at);
  }
  return review;
}

/**
 * Every review `authorId` holds on the PR, pending ones included. The whole
 * list is read, and an entry that will not parse fails the answer: a
 * skipped entry could be the review the caller asks about.
 */
export async function listReviewsByAuthor(
  octokit: Octokit,
  input: ListReviewsByAuthorInput,
): Promise<Result<readonly AuthoredReview[], GitHubApiError>> {
  const context = "list reviews by author";
  const listed = await readReviewList(octokit, input, context);
  if (!listed.ok) {
    return listed;
  }

  const parsed = authoredReviewListSchema.safeParse(listed.value);
  if (!parsed.success) {
    return { ok: false, error: unexpectedResponseError(context) };
  }
  const authored = parsed.data.filter(
    (entry) =>
      typeof entry.user?.id === "number" &&
      BigInt(entry.user.id) === input.authorId,
  );
  return { ok: true, value: authored.map(shapeAuthoredReview) };
}

const PENDING_COMMENTS_QUERY = `
query PendingReviewComments($id: ID!, $cursor: String) {
  node(id: $id) {
    ... on PullRequestReview {
      comments(first: 100, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          path
          body
        }
      }
    }
  }
}`;

const pendingCommentsResponseSchema = z.object({
  node: z
    .object({
      comments: z.object({
        pageInfo: z.object({
          hasNextPage: z.boolean(),
          endCursor: z.string().nullable(),
        }),
        nodes: z.array(z.object({ path: z.string(), body: z.string() })),
      }),
    })
    .nullable(),
});

const MAX_COMMENT_PAGES = 10;

/**
 * The throttling plugin reads the first, the retry plugin the second, which
 * would otherwise send a 429 again.
 */
const NEVER_REPLAYED = { replayOnRateLimit: false, retries: 0 } as const;
/** Sent again only by the throttling plugin, once and within the client's cap. */
const REPLAYED_ON_LIMIT = { retries: 0 } as const;

export interface ListPendingCommentsOptions {
  /** Sits a rate limit out up to the client's cap; otherwise a limit fails the read at once. */
  readonly waitsOutLimit?: boolean;
}

/** One comment a pending review holds, by the words and file it is known by. */
export interface PendingReviewComment {
  readonly path: string;
  readonly body: string;
}

/**
 * Every comment a pending review carries. A viewer reads their own pending
 * review through GraphQL. A list that cannot be read whole fails the answer:
 * a comment left out could be work the viewer has not sent. A rate limit fails
 * it at once unless the caller waits: a submit asks under its claim, which a
 * long wait outlasts.
 */
export async function listPendingReviewComments(
  octokit: Octokit,
  reviewNodeId: string,
  { waitsOutLimit = false }: ListPendingCommentsOptions = {},
): Promise<Result<readonly PendingReviewComment[], GitHubApiError>> {
  const context = "list pending review comments";
  const request = waitsOutLimit ? REPLAYED_ON_LIMIT : NEVER_REPLAYED;
  const comments: PendingReviewComment[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < MAX_COMMENT_PAGES; page += 1) {
    let response: unknown;
    try {
      response = await octokit.graphql(PENDING_COMMENTS_QUERY, {
        id: reviewNodeId,
        cursor,
        request,
      });
    } catch (error) {
      return { ok: false, error: mapGraphqlErrorWithWait(error, context) };
    }

    const parsed = pendingCommentsResponseSchema.safeParse(response);
    if (!parsed.success || parsed.data.node === null) {
      break;
    }
    const { nodes, pageInfo } = parsed.data.node.comments;
    comments.push(...nodes);
    if (!pageInfo.hasNextPage) {
      return { ok: true, value: comments };
    }
    if (pageInfo.endCursor === null) {
      break;
    }
    cursor = pageInfo.endCursor;
  }
  return { ok: false, error: unexpectedResponseError(context) };
}

const REST_COMMENTS_PER_PAGE = 100;

const restCommentsSchema = z.array(
  z.object({ path: z.string(), body: z.string() }),
);

/**
 * Every comment a review carries, over REST, whose rate limit is counted apart
 * from GraphQL's. It fails as `listPendingReviewComments` does. Paged by hand:
 * octokit's own paging drops `request`, and with it the no-replay rule.
 */
export async function listCommentsForReview(
  octokit: Octokit,
  input: DeletePendingPullRequestReviewInput,
): Promise<Result<readonly PendingReviewComment[], GitHubApiError>> {
  const context = "list comments for a review";
  const comments: PendingReviewComment[] = [];

  for (let page = 1; page <= MAX_COMMENT_PAGES; page += 1) {
    let data: unknown;
    try {
      const response = await octokit.rest.pulls.listCommentsForReview({
        owner: input.owner,
        repo: input.repo,
        pull_number: input.prNumber,
        review_id: Number(input.reviewId),
        per_page: REST_COMMENTS_PER_PAGE,
        page,
        request: NEVER_REPLAYED,
      });
      data = response.data;
    } catch (error) {
      return { ok: false, error: mapRequestError(error, context) };
    }

    const parsed = restCommentsSchema.safeParse(data);
    if (!parsed.success) {
      break;
    }
    comments.push(...parsed.data);
    if (parsed.data.length < REST_COMMENTS_PER_PAGE) {
      return { ok: true, value: comments };
    }
  }
  return { ok: false, error: unexpectedResponseError(context) };
}

/** Delete a pending review; one already gone (404) is a success. */
export async function deletePendingPullRequestReview(
  octokit: Octokit,
  input: DeletePendingPullRequestReviewInput,
): Promise<Result<void, GitHubApiError>> {
  try {
    await octokit.rest.pulls.deletePendingReview({
      owner: input.owner,
      repo: input.repo,
      pull_number: input.prNumber,
      review_id: Number(input.reviewId),
    });
    return { ok: true, value: undefined };
  } catch (error) {
    if (
      error instanceof RequestError &&
      error.status === HttpStatuses.NOT_FOUND
    ) {
      return { ok: true, value: undefined };
    }
    return {
      ok: false,
      error: mapRequestError(error, "delete pending pull request review"),
    };
  }
}
