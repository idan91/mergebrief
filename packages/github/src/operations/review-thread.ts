// Review threads attached to a PENDING review through GraphQL: the only
// surface that anchors a FILE comment (REST's grouped comments[] drops
// subject_type). A rejected anchor arrives as a thrown GraphQL error typed
// UNPROCESSABLE. For a thread sent alone, HTTP 200 with `thread: null` is one too.
import type { Octokit } from "octokit";
import { z } from "zod/v4";
import {
  GitHubApiErrorCodes,
  hasOnlyGraphqlErrorType,
  mapGraphqlError,
  readRetryAfterSeconds,
  unexpectedResponseError,
  type GitHubApiError,
} from "../errors";
import type { Result, ReviewCommentSide, ValueOf } from "types";
import { readPartialData } from "./partial-data";

/** What a review comment anchors to; file comments omit line and side. */
export const ReviewSubjectTypes = {
  LINE: "line",
  FILE: "file",
} as const;
export type ReviewSubjectType = ValueOf<typeof ReviewSubjectTypes>;

/** GraphQL's `PullRequestReviewThreadSubjectType` casing for our vocabulary. */
const SubjectTypeOnWire: Readonly<Record<ReviewSubjectType, string>> = {
  [ReviewSubjectTypes.LINE]: "LINE",
  [ReviewSubjectTypes.FILE]: "FILE",
};

interface ReviewThreadBase {
  /** The pending review's GraphQL node id. */
  readonly reviewNodeId: string;
  readonly path: string;
  readonly body: string;
}

export interface LineReviewThreadInput extends ReviewThreadBase {
  readonly subjectType: typeof ReviewSubjectTypes.LINE;
  /** The anchor line (the END line for a multi-line comment). */
  readonly line: number;
  readonly side: ReviewCommentSide;
  /** First line of a multi-line comment; omit for single-line. */
  readonly startLine?: number;
  readonly startSide?: ReviewCommentSide;
}

export interface FileReviewThreadInput extends ReviewThreadBase {
  readonly subjectType: typeof ReviewSubjectTypes.FILE;
}

export type AddReviewThreadInput =
  | LineReviewThreadInput
  | FileReviewThreadInput;

export interface ReviewThread {
  /** The thread's GraphQL node id. */
  readonly threadId: string;
}

const CONTEXT = "add pull request review thread";
const REJECTED_ANCHOR_TYPE = "UNPROCESSABLE";

const ADD_THREAD_MUTATION = `
mutation AddPullRequestReviewThread($input: AddPullRequestReviewThreadInput!) {
  addPullRequestReviewThread(input: $input) {
    thread {
      id
    }
  }
}`;

const mutationResponseSchema = z.object({
  addPullRequestReviewThread: z
    .object({
      thread: z.object({ id: z.string() }).nullable(),
    })
    .nullable(),
});

interface ThreadMutationInput {
  pullRequestReviewId: string;
  path: string;
  body: string;
  subjectType: string;
  line?: number;
  side?: ReviewCommentSide;
  startLine?: number;
  startSide?: ReviewCommentSide;
}

/** The mutation input on the wire; the start pair rides only on ranges. */
function shapeThreadMutationInput(
  input: AddReviewThreadInput,
): ThreadMutationInput {
  const variables: ThreadMutationInput = {
    pullRequestReviewId: input.reviewNodeId,
    path: input.path,
    body: input.body,
    subjectType: SubjectTypeOnWire[input.subjectType],
  };
  if (input.subjectType === ReviewSubjectTypes.FILE) {
    return variables;
  }

  variables.line = input.line;
  variables.side = input.side;
  if (input.startLine !== undefined) {
    variables.startLine = input.startLine;
  }
  if (input.startSide !== undefined) {
    variables.startSide = input.startSide;
  }
  return variables;
}

function shapeAnchorRejection(): GitHubApiError {
  return {
    code: GitHubApiErrorCodes.ANCHOR_REJECTED,
    message: `failed to ${CONTEXT}: GitHub rejected the anchor`,
  };
}

/**
 * Attach one thread, line or file, to a pending review, authored by whoever
 * the octokit's token identifies. A rejected anchor answers
 * `anchor-rejected` whether GitHub voids the payload or throws an
 * UNPROCESSABLE entry, the one failure a caller folds instead of aborting on.
 */
export async function addPullRequestReviewThread(
  octokit: Octokit,
  input: AddReviewThreadInput,
): Promise<Result<ReviewThread, GitHubApiError>> {
  let response: unknown;
  try {
    response = await octokit.graphql(ADD_THREAD_MUTATION, {
      input: shapeThreadMutationInput(input),
    });
  } catch (error) {
    if (hasOnlyGraphqlErrorType(error, REJECTED_ANCHOR_TYPE)) {
      return { ok: false, error: shapeAnchorRejection() };
    }
    return { ok: false, error: mapGraphqlError(error, CONTEXT) };
  }

  const parsed = mutationResponseSchema.safeParse(response);
  const payload = parsed.success
    ? parsed.data.addPullRequestReviewThread
    : null;
  if (payload === null) {
    return { ok: false, error: unexpectedResponseError(CONTEXT) };
  }
  if (payload.thread === null) {
    return { ok: false, error: shapeAnchorRejection() };
  }
  return { ok: true, value: { threadId: payload.thread.id } };
}

/** Each thread in the order it was asked for; `undefined` is a rejected anchor. */
export type ReviewThreadOutcomes = readonly (ReviewThread | undefined)[];

const threadsResponseSchema = z.record(
  z.string(),
  z.object({ thread: z.object({ id: z.string() }).nullable() }).nullable(),
);

function buildThreadsMutation(aliases: readonly string[]): string {
  const variables = aliases.map(
    (alias) => `$${alias}: AddPullRequestReviewThreadInput!`,
  );
  const fields = aliases.map(
    (alias) =>
      `  ${alias}: addPullRequestReviewThread(input: $${alias}) { thread { id } }`,
  );
  return [
    `mutation AddPullRequestReviewThreads(${variables.join(", ")}) {`,
    ...fields,
    "}",
  ].join("\n");
}

interface ThreadsAnswer {
  readonly data: unknown;
  readonly rejected: ReadonlySet<string>;
}

/** What a thrown answer still says, when refused anchors are all it reports. */
function readRejectedAnchors(error: unknown): ThreadsAnswer | undefined {
  if (!hasOnlyGraphqlErrorType(error, REJECTED_ANCHOR_TYPE)) {
    return undefined;
  }
  const partial = readPartialData(error);
  if (partial === undefined) {
    return undefined;
  }
  return { data: partial.data, rejected: partial.unanswered };
}

function readThreadOutcomes(
  aliases: readonly string[],
  answer: ThreadsAnswer,
): Result<ReviewThreadOutcomes, GitHubApiError> {
  const refused = {
    ok: false,
    error: unexpectedResponseError(CONTEXT),
  } as const;
  const parsed = threadsResponseSchema.safeParse(answer.data);
  if (!parsed.success) {
    return refused;
  }

  const outcomes: (ReviewThread | undefined)[] = [];
  for (const alias of aliases) {
    const payload = parsed.data[alias];
    if (answer.rejected.has(alias)) {
      outcomes.push(undefined);
      continue;
    }
    const thread = payload?.thread ?? undefined;
    if (thread === undefined) {
      return refused;
    }
    outcomes.push({ threadId: thread.id });
  }
  return { ok: true, value: outcomes };
}

/** octokit waits out no rate limit here, so the wait GitHub named goes along. */
function shapeThreadsFailure(error: unknown): GitHubApiError {
  const failure = mapGraphqlError(error, CONTEXT);
  const retryAfterSeconds = readRetryAfterSeconds(error);
  const isRateLimited = failure.code === GitHubApiErrorCodes.RATE_LIMITED;
  if (!isRateLimited || retryAfterSeconds === undefined) {
    return failure;
  }
  return { ...failure, retryAfterSeconds };
}

/**
 * Attach several threads to one pending review in one request, which GitHub
 * runs in order. A failure says nothing about which of them landed, so the
 * caller deletes the review. Never replayed on a rate limit: one met part way
 * leaves the first threads attached, and a replay would attach them twice.
 */
export async function addPullRequestReviewThreads(
  octokit: Octokit,
  inputs: readonly AddReviewThreadInput[],
): Promise<Result<ReviewThreadOutcomes, GitHubApiError>> {
  const aliases = inputs.map((_input, index) => `thread${index}`);
  const variables = Object.fromEntries(
    inputs.map((input, index) => [
      `thread${index}`,
      shapeThreadMutationInput(input),
    ]),
  );

  let answer: ThreadsAnswer;
  try {
    const data: unknown = await octokit.graphql(buildThreadsMutation(aliases), {
      ...variables,
      request: { replayOnRateLimit: false },
    });
    answer = { data, rejected: new Set() };
  } catch (error) {
    const rejections = readRejectedAnchors(error);
    if (rejections === undefined) {
      return { ok: false, error: shapeThreadsFailure(error) };
    }
    answer = rejections;
  }
  return readThreadOutcomes(aliases, answer);
}
