// Submit publishes server-held comments pinned to the reviewed base/head span.
// Pass receipts through verbatim so callers need not parse stderr to recover.
import {
  ApiErrorCodes,
  ProductActionIds,
  ProductQueryIds,
  ProductOperations,
  type ConfirmReviewBody,
  type GenerateBriefBody,
  type ReplyToCommentBody,
} from "contract";
import { ReviewOutcomes } from "types/reviews";
import { CliError, ExitCodes } from "../../exit";
import type { ApiClient, ApiResponse } from "../../client";
import {
  clearUnconfirmedReview,
  readUnconfirmedReview,
  saveUnconfirmedReview,
} from "../../profile/unconfirmed-reviews";
import { readPayload } from "../inputs";
import type { SpanFlags } from "../span/types";
import { previewBodySchema, previewIdSchema } from "./schemas";
import type { BriefSpan, CommandIo, CliDeps } from "../../types";
import { buildRequestPath } from "../request-path";
import type { RepoTarget } from "../target";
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

export interface SubmitOptions extends SpanFlags {
  readonly preview?: boolean;
  readonly confirm?: string;
  readonly includeReceipt?: boolean;
  readonly payload?: string;
  readonly file?: string;
  readonly outcome?: string;
  readonly body?: string;
}

export async function readSubmitRequest(
  deps: CliDeps,
  options: SubmitOptions,
): Promise<SubmitRequest> {
  const { payload, file, confirm, preview, outcome, body, includeReceipt } =
    options;
  if (payload !== undefined && file !== undefined) {
    throw new CliError(
      ExitCodes.USAGE,
      "--payload and --file name the same input: pass one",
    );
  }
  const source = payload ?? file;
  const flags =
    outcome !== undefined || body !== undefined || includeReceipt !== undefined;
  const confirming = confirm !== undefined;
  if (Boolean(preview) === confirming) {
    throw new CliError(
      ExitCodes.USAGE,
      "pass either --preview or --confirm <id>",
    );
  }
  if (confirm !== undefined) {
    const previewId = previewIdSchema.safeParse(confirm);
    const mixed = flags || source !== undefined;
    if (mixed || !previewId.success) {
      throw new CliError(
        ExitCodes.USAGE,
        "--confirm requires a preview id and no review inputs",
      );
    }
    return {
      operation: ProductActionIds.CONFIRM_REVIEW,
      body: { previewId: previewId.data },
    };
  }
  if (source === undefined) {
    return {
      operation: ProductActionIds.PREVIEW_REVIEW,
      body: {
        outcome: outcome ?? ReviewOutcomes.COMMENT,
        body,
        includeReceipt,
      },
    };
  }
  if (flags) {
    throw new CliError(
      ExitCodes.USAGE,
      "-F and the convenience flags are mutually exclusive",
    );
  }
  const raw = await readPayload(deps, source);
  const parsed = previewBodySchema.safeParse(raw);
  if (!parsed.success) {
    throw new CliError(
      ExitCodes.USAGE,
      "the preview payload needs an outcome and accepts only optional body text and a boolean includeReceipt",
    );
  }
  return { operation: ProductActionIds.PREVIEW_REVIEW, body: parsed.data };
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

export type SubmitRequest =
  | { operation: typeof ProductActionIds.PREVIEW_REVIEW; body: object }
  | {
      operation: typeof ProductActionIds.CONFIRM_REVIEW;
      body: ConfirmReviewBody;
    };

function sendReviewRequest(
  { client, repoId }: RepoTarget,
  prNumber: number,
  span: BriefSpan,
  { operation, body }: SubmitRequest,
): Promise<ApiResponse> {
  return client.request({
    method: ProductOperations[operation].method,
    path: buildRequestPath(
      operation,
      { repoId, prNumber },
      { base: span.base, head: span.head },
    ),
    body,
  });
}

/** Names the review whose submit answer was lost, so the server refuses to preview over one that got through. */
async function previewReview(
  target: RepoTarget,
  prNumber: number,
  span: BriefSpan,
  body: object,
): Promise<ApiResponse> {
  const operation = ProductActionIds.PREVIEW_REVIEW;
  const address = { repoId: target.repoId, prNumber };
  const unconfirmedPreviewId = readUnconfirmedReview(target.cache, address);
  if (unconfirmedPreviewId === undefined) {
    return sendReviewRequest(target, prNumber, span, { operation, body });
  }
  try {
    const response = await sendReviewRequest(target, prNumber, span, {
      operation,
      body: { ...body, unconfirmedPreviewId },
    });
    clearUnconfirmedReview(target.cache, address);
    return response;
  } catch (error) {
    const told =
      error instanceof CliError &&
      error.wireCode === ApiErrorCodes.REVIEW_ALREADY_DELIVERED;
    if (told) {
      clearUnconfirmedReview(target.cache, address);
    }
    throw error;
  }
}

/** Recorded before it goes out, so a run that is killed or loses its answer leaves a trace. */
async function confirmReview(
  target: RepoTarget,
  prNumber: number,
  span: BriefSpan,
  body: ConfirmReviewBody,
): Promise<ApiResponse> {
  const operation = ProductActionIds.CONFIRM_REVIEW;
  const address = { repoId: target.repoId, prNumber };
  const earlier = readUnconfirmedReview(target.cache, address);
  saveUnconfirmedReview(target.cache, address, body.previewId);
  try {
    const response = await sendReviewRequest(target, prNumber, span, {
      operation,
      body,
    });
    clearUnconfirmedReview(target.cache, address);
    return response;
  } catch (error) {
    const refused =
      error instanceof CliError && error.code !== ExitCodes.GENERIC;
    // A refusal says nothing about an earlier review whose answer was lost.
    if (refused && earlier !== undefined) {
      saveUnconfirmedReview(target.cache, address, earlier);
    } else if (refused) {
      clearUnconfirmedReview(target.cache, address);
    }
    throw error;
  }
}

export async function runSubmit(
  target: RepoTarget,
  prNumber: number,
  span: BriefSpan,
  request: SubmitRequest,
): Promise<void> {
  const { io } = target;
  const { operation } = request;
  const response =
    operation === ProductActionIds.PREVIEW_REVIEW
      ? await previewReview(target, prNumber, span, request.body)
      : await confirmReview(target, prNumber, span, request.body);

  if (operation === ProductActionIds.PREVIEW_REVIEW) {
    io.stdout(
      io.json
        ? response.bodyText
        : `review preview (not submitted): ${response.bodyText}\n`,
    );
    return;
  }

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

export async function runSharedReviews(
  client: ApiClient,
  repoId: string,
  prNumber: number,
  span: BriefSpan,
  io: CommandIo,
  attempt?: string,
): Promise<void> {
  const query = { base: span.base, head: span.head };
  const path =
    attempt === undefined
      ? buildRequestPath(
          ProductQueryIds.READ_SHARED_REVIEWS,
          { repoId, prNumber },
          query,
        )
      : buildRequestPath(
          ProductQueryIds.READ_REVIEW_ATTEMPT,
          { repoId, prNumber, id: attempt },
          query,
        );
  const response = await client.request({
    method: ProductOperations[ProductQueryIds.READ_SHARED_REVIEWS].method,
    path,
  });
  io.stdout(io.json ? response.bodyText : `${response.bodyText}\n`);
}
