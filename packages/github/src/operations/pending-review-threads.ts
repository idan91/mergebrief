import type { Octokit } from "octokit";
import {
  ReviewCommentSides,
  ThreadSubjectTypes,
  type Mutable,
  type Result,
  type ReviewCommentSide,
} from "types";
import { z } from "zod/v4";
import {
  mapGraphqlErrorWithWait,
  unexpectedResponseError,
  type GitHubApiError,
} from "../errors";
import type { PendingReviewComment } from "./review-pending";
import { ReviewSubjectTypes, type ReviewSubjectType } from "./review-thread";

export interface PendingReviewThreadsInput {
  /** The pending review's GraphQL node id. */
  readonly reviewNodeId: string;
  /** The threads GitHub answered for when they were attached. */
  readonly threadIds: readonly string[];
}

/** One comment of a pending review, as GitHub holds it and where it sits. */
export interface PendingReviewThread {
  readonly path: string;
  readonly body: string;
  readonly subjectType: ReviewSubjectType;
  readonly side: ReviewCommentSide;
  /** Absent on a file comment, as is the start pair on a single line. */
  readonly line?: number;
  readonly startLine?: number;
  readonly startSide?: ReviewCommentSide;
}

export interface PendingReviewThreads {
  /** The threads asked for that the review holds, in the order GitHub made them. */
  readonly threads: readonly PendingReviewThread[];
  /** The review's comments that start none of those threads. */
  readonly otherComments: readonly PendingReviewComment[];
}

const CONTEXT = "read pending review threads";

// `original*` lines are the ones on the commit the review is pinned to: a
// push while the review is pending moves or clears the current ones.
const PENDING_REVIEW_THREADS_QUERY = `
query PendingReviewThreads($id: ID!, $threadIds: [ID!]!) {
  node(id: $id) {
    ... on PullRequestReview {
      comments(first: 100) {
        totalCount
        nodes {
          id
          fullDatabaseId
          path
          body
        }
      }
    }
  }
  nodes(ids: $threadIds) {
    ... on PullRequestReviewThread {
      path
      subjectType
      diffSide
      originalLine
      startDiffSide
      originalStartLine
      comments(first: 1) {
        nodes {
          id
          body
        }
      }
    }
  }
}`;

const threadSchema = z.object({
  path: z.string(),
  subjectType: z.enum(ThreadSubjectTypes),
  diffSide: z.enum(ReviewCommentSides),
  originalLine: z.number().nullable(),
  startDiffSide: z.enum(ReviewCommentSides).nullable(),
  originalStartLine: z.number().nullable(),
  comments: z.object({
    nodes: z.array(z.object({ id: z.string(), body: z.string() })),
  }),
});

const responseSchema = z.object({
  node: z.object({
    comments: z.object({
      totalCount: z.number(),
      nodes: z.array(
        z.object({
          id: z.string(),
          fullDatabaseId: z
            .union([z.string(), z.number()])
            .pipe(z.coerce.bigint()),
          path: z.string(),
          body: z.string(),
        }),
      ),
    }),
  }),
  nodes: z.array(threadSchema.nullable()),
});

type ThreadOnWire = z.infer<typeof threadSchema>;

function shapePendingThread(
  thread: ThreadOnWire,
  body: string,
): PendingReviewThread {
  const pending: Mutable<PendingReviewThread> = {
    path: thread.path,
    body,
    subjectType:
      thread.subjectType === ThreadSubjectTypes.FILE
        ? ReviewSubjectTypes.FILE
        : ReviewSubjectTypes.LINE,
    side: thread.diffSide,
  };
  if (thread.originalLine !== null) {
    pending.line = thread.originalLine;
  }
  if (thread.originalStartLine !== null) {
    pending.startLine = thread.originalStartLine;
  }
  if (thread.startDiffSide !== null) {
    pending.startSide = thread.startDiffSide;
  }
  return pending;
}

/**
 * What a pending review holds of the threads attached to it, in one request.
 * A viewer reads their own pending review through GraphQL. Order is the
 * comments' own ids, because GitHub documents none for the list.
 */
export async function readPendingReviewThreads(
  octokit: Octokit,
  input: PendingReviewThreadsInput,
): Promise<Result<PendingReviewThreads, GitHubApiError>> {
  let response: unknown;
  try {
    response = await octokit.graphql(PENDING_REVIEW_THREADS_QUERY, {
      id: input.reviewNodeId,
      threadIds: input.threadIds,
    });
  } catch (error) {
    return { ok: false, error: mapGraphqlErrorWithWait(error, CONTEXT) };
  }

  const parsed = responseSchema.safeParse(response);
  if (!parsed.success) {
    return { ok: false, error: unexpectedResponseError(CONTEXT) };
  }

  const threadByComment = new Map<string, PendingReviewThread>();
  for (const thread of parsed.data.nodes) {
    const comment = thread?.comments.nodes[0];
    if (thread !== null && comment !== undefined) {
      threadByComment.set(comment.id, shapePendingThread(thread, comment.body));
    }
  }

  const { totalCount, nodes } = parsed.data.node.comments;
  if (nodes.length !== totalCount) {
    return { ok: false, error: unexpectedResponseError(CONTEXT) };
  }
  const inOrder = nodes.toSorted((left, right) =>
    left.fullDatabaseId < right.fullDatabaseId ? -1 : 1,
  );
  const threads = inOrder.flatMap(({ id }) => threadByComment.get(id) ?? []);
  const otherComments = inOrder
    .filter(({ id }) => !threadByComment.has(id))
    .map(({ path, body }) => ({ path, body }));
  return { ok: true, value: { threads, otherComments } };
}
