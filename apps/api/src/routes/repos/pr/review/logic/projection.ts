import {
  RequestBounds,
  type PreviewReviewBody,
  type PreviewReviewResponse,
} from "contract";
import type { ReviewState } from "persistence";
import { AnchorStatuses, ReviewOutcomes, type Result } from "types";
import { foldEveryDraftIntoBody } from "../../publish";
import type {
  DraftAnchorOrphanedFailure,
  SubmitInvalidFailure,
} from "../types";
import { shapeReviewComment } from "./destination";

const SIGNATURE = "Submitted with MergeBrief";
const INVALID = { ok: false, error: { kind: "submit-invalid" } } as const;

type Projection = Omit<PreviewReviewResponse, "account" | "head" | "previewId">;
type ProjectionResult = Result<
  Projection,
  SubmitInvalidFailure | DraftAnchorOrphanedFailure
>;

export function projectReview(
  input: PreviewReviewBody,
  state: ReviewState,
): ProjectionResult {
  const { drafts } = state;
  const words = input.body?.trim();
  const emptyComment =
    input.outcome === ReviewOutcomes.COMMENT && !words && drafts.length === 0;
  if (emptyComment) {
    return INVALID;
  }
  if (drafts.some((draft) => draft.anchorStatus === AnchorStatuses.ORPHANED)) {
    return { ok: false, error: { kind: "draft-anchor-orphaned" } };
  }
  let signature = SIGNATURE;
  if (input.includeReceipt) {
    if (!state.receipt) {
      return INVALID;
    }
    const { read, chunks, addressed, dismissed, open } = state.receipt;
    const noun = drafts.length === 1 ? "comment" : "comments";
    const flagNoun = addressed === 1 ? "flag" : "flags";
    signature += `: ${read}/${chunks} chunks read · ${addressed} ${flagNoun} addressed · ${dismissed} dismissed · ${open} open · ${drafts.length} ${noun}`;
  }
  const body = words ? `${words}\n\n---\n\n${signature}` : signature;
  const fallbackBody = foldEveryDraftIntoBody(body, drafts);
  if (!fallbackBody || fallbackBody.length > RequestBounds.BODY_LENGTH) {
    return INVALID;
  }
  const projection = {
    outcome: input.outcome,
    body,
    comments: drafts.map(shapeReviewComment),
  };
  const value =
    drafts.length === 0 ? projection : { ...projection, fallbackBody };
  return { ok: true, value };
}
