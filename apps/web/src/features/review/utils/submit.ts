// The client-side refusal mirrors the route's deterministic 400s. The fold
// below rebuilds the exact string the route measures, so it must track
// `foldCommentsIntoBody` in apps/api's publish module character for character.
import {
  CommentAnchorKinds,
  DiffSides,
  DraftCommentStatuses,
  ReviewCommentSides,
  ReviewOutcomes,
  type DiffSide,
  type ReviewCommentSide,
  type ReviewOutcome,
} from "types";
import { RequestBounds, type ConfirmReviewBody } from "contract";
import type { TFunction } from "i18next";

import type {
  SessionDraftComment,
  UnplacedDrafts,
} from "../session/serverState";
import {
  isLineCommentAnchor,
  listDraftComments,
  type ReviewComment,
} from "./comments";
import type { SubmitReviewResult } from "./types";

const SIDE_TO_WIRE: Record<DiffSide, ReviewCommentSide> = {
  [DiffSides.OLD]: ReviewCommentSides.LEFT,
  [DiffSides.NEW]: ReviewCommentSides.RIGHT,
};

export type SubmitReviewAction = (
  confirmation: ConfirmReviewBody,
) => Promise<SubmitReviewResult>;

interface FoldedRange {
  side: DiffSide;
  /** Present only when the range genuinely crosses sides. */
  startSide?: DiffSide;
  startLine: number;
  endLine: number;
}

/** One folded block's inputs, the shape both draft sources map onto. */
interface FoldedDraft {
  path: string;
  /** Absent on a file comment. */
  range?: FoldedRange;
  body: string;
}

/**
 * The unplaced drafts the route still posts: status alone decides, as it does
 * in the route, so a draft held under an anchor this bundle predates counts.
 */
export function listUnplacedDrafts(
  drafts: readonly SessionDraftComment[],
): UnplacedDrafts {
  return drafts.filter((draft) => draft.status === DraftCommentStatuses.DRAFT);
}

function shapeFoldedDraft(draft: ReviewComment): FoldedDraft {
  const { anchor } = draft;
  const folded: FoldedDraft = { path: anchor.file, body: draft.body };
  const lineAnchored = isLineCommentAnchor(anchor);
  if (lineAnchored) {
    folded.range = anchor;
  }
  return folded;
}

function shapeUnplacedFoldedDraft(draft: SessionDraftComment): FoldedDraft {
  const folded: FoldedDraft = { path: draft.filePath, body: draft.body };
  if (draft.kind === CommentAnchorKinds.LINE) {
    folded.range = draft;
  }
  return folded;
}

function shapeFoldedRange(range: FoldedRange): string {
  const multiLine =
    range.startSide !== undefined || range.startLine < range.endLine;
  if (!multiLine) {
    return String(range.endLine);
  }
  const side = SIDE_TO_WIRE[range.side];
  const startSide = SIDE_TO_WIRE[range.startSide ?? range.side];
  if (startSide !== side) {
    return `${startSide} ${String(range.startLine)}-${side} ${String(range.endLine)}`;
  }
  return `${String(range.startLine)}-${String(range.endLine)}`;
}

function shapeFoldedBlock(draft: FoldedDraft): string {
  const location =
    draft.range === undefined
      ? draft.path
      : `${draft.path}:${shapeFoldedRange(draft.range)}`;
  return [`**\`${location}\`**`, "", draft.body].join("\n");
}

/** The route's preamble when every comment folded, one or many. */
function shapeEveryFoldedPreamble(count: number): string {
  if (count === 1) {
    return "This comment could not be anchored to the diff, so it is included here:";
  }
  return `These ${String(count)} comments could not be anchored to the diff, so they are included here:`;
}

/** The folded review body, measured against `RequestBounds.BODY_LENGTH`. */
export type FoldedReviewBody = string;

/**
 * The review body the route builds when GitHub rejects every anchor, the
 * worst case it measures against `RequestBounds.BODY_LENGTH` before posting anything.
 * The route folds every held draft, placed or not; the length does not
 * depend on their order. The preamble is the route's GitHub-facing text,
 * measured here, never shown.
 */
export function foldDraftsIntoBody(
  reviewBody: string,
  drafts: readonly ReviewComment[],
  unplacedDrafts: readonly SessionDraftComment[],
): FoldedReviewBody {
  const folded = [
    ...drafts.map(shapeFoldedDraft),
    ...unplacedDrafts.map(shapeUnplacedFoldedDraft),
  ];
  if (folded.length === 0) {
    return reviewBody;
  }
  const preamble = shapeEveryFoldedPreamble(folded.length);
  const sections: string[] = [];
  const hasReviewBody = reviewBody.trim() !== "";
  if (hasReviewBody) {
    sections.push(reviewBody);
  }
  sections.push("---", preamble, ...folded.map(shapeFoldedBlock));
  return sections.join("\n\n");
}

export interface SubmitBlockInput {
  outcome: ReviewOutcome | undefined;
  comments: readonly ReviewComment[];
  /** Held drafts this Brief has no chunk for; the route posts them too. */
  unplacedDrafts: readonly SessionDraftComment[];
  /** The reviewer's own words, before the signature line is added. */
  reviewComment: string;
  /** Use the exact outgoing body once the server has prepared it. */
  reviewBody: string;
}

/**
 * Why Submit is refused, or `undefined` when it may proceed. The fold and
 * path checks mirror deterministic route 400s with recoverable copy, because
 * a retry resubmits the same drafts. GitHub rejects a content-free COMMENT;
 * verdicts supply their own content.
 */
export function submitBlockedReason(
  t: TFunction,
  input: SubmitBlockInput,
): string | undefined {
  const drafts = listDraftComments(input.comments);
  const unplacedDrafts = listUnplacedDrafts(input.unplacedDrafts);
  const hasReviewComment = input.reviewComment.trim() !== "";
  const heldDraftCount = drafts.length + unplacedDrafts.length;

  const foldLength = foldDraftsIntoBody(
    input.reviewBody,
    drafts,
    unplacedDrafts,
  ).length;
  if (foldLength > RequestBounds.BODY_LENGTH) {
    const tooLarge = hasReviewComment
      ? t("review.submit.tooLargeWithReviewComment")
      : t("review.submit.tooLargeComments");
    return tooLarge;
  }
  const overlongPath = drafts.find(
    (draft) => draft.anchor.file.length > RequestBounds.PATH_LENGTH,
  );
  const unplacedTooLong = unplacedDrafts.some(
    (draft) => draft.filePath.length > RequestBounds.PATH_LENGTH,
  );
  if (overlongPath !== undefined || unplacedTooLong) {
    return t("review.submit.pathTooLong");
  }

  if (input.outcome === undefined) {
    return t("review.submit.outcomeNeeded");
  }
  if (input.outcome !== ReviewOutcomes.COMMENT) {
    return undefined;
  }
  const contentFree = heldDraftCount === 0 && !hasReviewComment;
  if (contentFree) {
    return t("review.submit.commentNeedsContent");
  }
  return undefined;
}

export interface FoldedCommentsCopy {
  /** The persistent note under the submit flow. */
  readonly note: string;
  /** The page announcement once the review posted. */
  readonly announcement: string;
}

/** What the reviewer reads once GitHub refused some anchors; a full fold never reads N of N. */
export function describeFoldedComments(
  t: TFunction,
  folded: number,
  total: number,
): FoldedCommentsCopy {
  if (folded < total) {
    const counts = { folded, total };
    return {
      note: t("review.submitResult.anchorsFolded", counts),
      announcement: t("review.submitResult.postedDegraded", counts),
    };
  }
  if (total === 1) {
    return {
      note: t("review.submitResult.anchorsFoldedSingle"),
      announcement: t("review.submitResult.postedDegradedSingle"),
    };
  }
  return {
    note: t("review.submitResult.anchorsFoldedEvery", { total }),
    announcement: t("review.submitResult.postedDegradedEvery", { total }),
  };
}
