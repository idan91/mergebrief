// Submit publishes server-held comments pinned to the reviewed base/head span.
// Only span shape is checked here; server validation failures map to exit 5.
// Pass receipts through verbatim so callers need not parse stderr to recover.
import {
  ProductActionIds,
  ProductOperations,
  type GenerateBriefBody,
  type ReplyToCommentBody,
} from "contract";
import { ReviewOutcomes } from "types/reviews";
import { CliError, ExitCodes } from "../../exit";
import type { ApiClient } from "../../client";
import type { BriefSpan, CommandIo } from "../../types";
import { buildRequestPath } from "../request-path";
import { isRecord } from "../../utils";

// ---------------------------------------------------------------------------
// reply
// ---------------------------------------------------------------------------

export interface ReplyOptions {
  readonly pr: number;
  readonly body: string;
}

/** POST one reply under a review comment; the receipt is passthrough. */
export async function runReply(
  client: ApiClient,
  repoId: string,
  commentId: string,
  options: ReplyOptions,
  io: CommandIo,
): Promise<void> {
  const body: ReplyToCommentBody = { body: options.body };
  const response = await client.request({
    method: ProductOperations[ProductActionIds.REPLY_TO_COMMENT].method,
    path: buildRequestPath(ProductActionIds.REPLY_TO_COMMENT, {
      repoId,
      prNumber: options.pr,
      commentId,
    }),
    body,
  });
  if (io.json) {
    io.stdout(response.bodyText); // verbatim receipt: {commentId}
    return;
  }
  io.stdout(`replied (receipt: ${response.bodyText})\n`);
}

// ---------------------------------------------------------------------------
// thread resolution + ready, span-less GitHub-backed writes
// ---------------------------------------------------------------------------

/** POST resolve/unresolve on a thread's root comment; receipt passthrough. */
export async function runThreadResolution(
  client: ApiClient,
  repoId: string,
  prNumber: number,
  commentId: string,
  resolved: boolean,
  io: CommandIo,
): Promise<void> {
  const operation = resolved
    ? ProductActionIds.RESOLVE_THREAD
    : ProductActionIds.UNRESOLVE_THREAD;
  const response = await client.request({
    method: ProductOperations[operation].method,
    path: buildRequestPath(operation, { repoId, prNumber, commentId }),
  });
  if (io.json) {
    io.stdout(response.bodyText); // verbatim receipt
    return;
  }
  io.stdout(`${response.bodyText}\n`);
}

/** POST mark-ready; its success is a 204, so stdout stays empty. */
export async function runReady(
  client: ApiClient,
  repoId: string,
  prNumber: number,
): Promise<void> {
  await client.request({
    method: ProductOperations[ProductActionIds.MARK_READY].method,
    path: buildRequestPath(ProductActionIds.MARK_READY, { repoId, prNumber }),
  });
}

/**
 * POST regenerate: Generate on the PR's current head, released from a hold
 * or rerun after a failure. The 202 carries no body, so stdout stays empty.
 */
export async function runRegenerate(
  client: ApiClient,
  repoId: string,
  prNumber: number,
): Promise<void> {
  await client.request({
    method: ProductOperations[ProductActionIds.REGENERATE_BRIEF].method,
    path: buildRequestPath(ProductActionIds.REGENERATE_BRIEF, {
      repoId,
      prNumber,
    }),
  });
}

/**
 * POST generate-brief, URL-box generation, no confirm prompt (the operator's
 * own key, mirroring the web URL box). The 202 body ({repoId, prNumber}) is
 * passthrough.
 */
export async function runGenerate(
  client: ApiClient,
  url: string,
  io: CommandIo,
): Promise<void> {
  const body: GenerateBriefBody = { url };
  const response = await client.request({
    method: ProductOperations[ProductActionIds.GENERATE_BRIEF].method,
    path: buildRequestPath(ProductActionIds.GENERATE_BRIEF, {}),
    body,
  });
  if (io.json) {
    io.stdout(response.bodyText); // verbatim receipt
    return;
  }
  io.stdout(`${response.bodyText}\n`);
}

// ---------------------------------------------------------------------------
// submit
// ---------------------------------------------------------------------------

export interface SubmitInput {
  /** Parsed `-F` payload, if one was given. */
  readonly payload?: unknown;
  /** The raw flag: the server validates it, so an unknown value relays its 400. */
  readonly outcome?: string | undefined;
  readonly body?: string | undefined;
}

/** The submit body the convenience flags build when no `-F` payload is given. */
interface SubmitFlagPayload {
  outcome: string;
  body?: string;
}

/**
 * Assemble the submit payload. `-F` (file/stdin) and the convenience flags
 * are mutually exclusive, a defined precedence beats a silent merge. The
 * payload carries the outcome and the review body; the comments are the
 * drafts the server holds, so there is nothing here to send them in.
 */
export function buildSubmitPayload(input: SubmitInput): unknown {
  const hasFlags = input.outcome !== undefined || input.body !== undefined;
  if (input.payload !== undefined && hasFlags) {
    throw new CliError(
      ExitCodes.USAGE,
      "-F and the convenience flags (--outcome/--body) are mutually exclusive",
    );
  }
  if (input.payload !== undefined) {
    return input.payload;
  }

  const payload: SubmitFlagPayload = {
    outcome: input.outcome ?? ReviewOutcomes.COMMENT,
  };

  if (input.body !== undefined) {
    payload.body = input.body;
  }

  return payload;
}

/**
 * The stderr line a receipt with folded comments earns, counts included;
 * `undefined` when nothing folded or the receipt carries no counts.
 */
function describeFoldWarning(bodyText: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed)) {
    return undefined;
  }

  const folded = parsed["commentsFolded"];
  const total = parsed["commentsTotal"];
  const counted = typeof folded === "number" && typeof total === "number";
  if (!counted || folded < 1) {
    return undefined;
  }
  return `WARNING: ${folded} of ${total} comments were folded into the review body because GitHub rejected their anchors`;
}

/**
 * POST the review; the receipt ({reviewId, commentsFolded, commentsTotal})
 * is passthrough. Takes the ALREADY-BUILT payload (`buildSubmitPayload`),
 * the caller builds it before any network work so usage errors (exit 2) fire
 * before target resolution can fail with exit 4.
 */
export async function runSubmit(
  client: ApiClient,
  repoId: string,
  prNumber: number,
  span: BriefSpan,
  payload: unknown,
  io: CommandIo,
): Promise<void> {
  const response = await client.request({
    method: ProductOperations[ProductActionIds.SUBMIT_REVIEW].method,
    path: buildRequestPath(
      ProductActionIds.SUBMIT_REVIEW,
      { repoId, prNumber },
      { base: span.base, head: span.head },
    ),
    body: payload,
  });

  // The fold warns on stderr in both output modes: stdout carries the
  // receipt verbatim, and stderr is free on an exit-0 run.
  const foldWarning = describeFoldWarning(response.bodyText);
  if (foldWarning !== undefined) {
    io.stderr(foldWarning);
  }

  if (io.json) {
    io.stdout(response.bodyText); // verbatim receipt
    return;
  }
  io.stdout(`review submitted (receipt: ${response.bodyText})\n`);
}
