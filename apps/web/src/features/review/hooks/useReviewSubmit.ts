// Owns pending/blocked/error/note state and the result-kind copy. The action
// is injected by the DB route; absent action = the local demo path.
import { CONFIRM_FAILURE_KEYS } from "../publication/consts";
import type { PreviewResult, PreviewReviewAction } from "../publication/types";
import { useTranslation } from "react-i18next";
import { useCallback, useRef, useState } from "react";
import { useStore } from "zustand";

import { useCommittedRef } from "@web/hooks/useCommittedRef";

import { listDraftComments, type ReviewComment } from "../utils/comments";
import type { PreviewReviewResponse } from "contract";
import { ReviewOutcomes, type ReviewOutcome } from "types";
import type { SessionDraftComment } from "../session/serverState";
import type { ReviewSessionActions } from "../session/store";
import type { ReviewFlowStore } from "../session/flow/store";
import {
  describeFoldedComments,
  listUnplacedDrafts,
  submitBlockedReason,
  type SubmitReviewAction,
} from "../utils/submit";
import {
  SubmitReviewResultKinds,
  type SubmitReviewResult,
} from "../utils/types";

type SubmittedReview = Extract<
  SubmitReviewResult,
  { kind: typeof SubmitReviewResultKinds.SUBMITTED }
>;

export interface UseReviewSubmitInput {
  /** The DB route's transport; `undefined` on the local demo path. */
  action: SubmitReviewAction | undefined;
  /** The DB route's preview; `undefined` where there is nothing to submit to. */
  previewAction: PreviewReviewAction | undefined;
  /** Keys the durable submitted-flip in sessionStorage on success. */
  briefId: string;
  outcome: ReviewOutcome | undefined;
  comments: ReviewComment[];
  /** Held drafts this Brief has no chunk for; the route posts them too. */
  unplacedDrafts: readonly SessionDraftComment[];
  /** A getter, not the string: the owning screen must not re-render per keystroke. */
  getReviewComment: () => string;
  /** Called with the text captured at click time, so an in-flight edit survives. */
  consumeReviewComment: (sent: string) => void;
  /** Ids captured at click time: a draft added mid-flight is never marked posted. */
  markSubmitted: (ids: readonly string[]) => void;
  /** The own-comment join key for conversation reconciliation. */
  recordSubmittedReview: (reviewId: number) => void;
  /** Carries failure copy too: the drawer may be inert by the time it settles. */
  announce: (message: string) => void;
  /** Local submitted cards keep rendering until the refetch contains them. */
  invalidateConversation: (() => void) | undefined;
  closeSubmit: () => void;
  /** A follow-up submit must not re-post the same approval or request-changes. */
  resetOutcome: () => void;
  /** Hard-guards `submit()`: e.g. a post-now in flight would duplicate on GitHub. */
  blockedExternally?: string | undefined;
  /** The session store's write count, held from the request until the flip lands. */
  trackWrite: ReviewSessionActions["trackWrite"];
  /** The per-Brief flow store: the submit copy lives there, so a switch starts clean. */
  flowStore: ReviewFlowStore;
  /** GitHub refuses an author's Approve or Request changes on their own PR. */
  viewerIsAuthor: boolean;
}

export interface UseReviewSubmitValue {
  /** False on the local demo path, the caller keeps its mock behavior. */
  available: boolean;
  pending: boolean;
  /**
   * Why Submit is disabled (reachable text, not hover-only), evaluated
   * against a caller-supplied review-comment draft so the owning screen need
   * not re-render per keystroke. The external block wins over content rules.
   */
  blockedReasonWith: (
    reviewComment: string,
    reviewBody?: string,
  ) => string | undefined;
  /** The current failure copy; announced assertively where rendered. */
  error: string | null;
  /** The sent preview whose delivery is unknown; submitting it again checks it. */
  unconfirmedPreviewId: string | undefined;
  /** Persistent receipt note (anchoring degradation), survives the toast. */
  note: string | null;
  submit: (preview: PreviewReviewResponse) => void;
  /** Prepares a review, asking first whether the unconfirmed one was posted. */
  previewReview: PreviewReviewAction | undefined;
  clearError: () => void;
}

function isDeliveryUnknown({ kind }: SubmitReviewResult): boolean {
  return (
    kind === SubmitReviewResultKinds.INDETERMINATE ||
    kind === SubmitReviewResultKinds.DELIVERY_UNCONFIRMED
  );
}

/** Answers that say nothing about where a sent review stands. */
const UNSETTLED_CHECKS: ReadonlySet<SubmitReviewResult["kind"]> = new Set([
  SubmitReviewResultKinds.UPSTREAM,
  SubmitReviewResultKinds.UNAUTHORIZED,
  SubmitReviewResultKinds.PENDING_REVIEW_HELD,
  SubmitReviewResultKinds.NOT_FOUND,
  SubmitReviewResultKinds.GITHUB_PERMISSION,
  SubmitReviewResultKinds.NO_WRITE_ACCESS,
]);

/** A new preview, or word that the old review was posted, ends the doubt. */
function isUnconfirmedSettled(result: PreviewResult): boolean {
  return (
    result.ok || result.error.kind === SubmitReviewResultKinds.ALREADY_DELIVERED
  );
}

export function useReviewSubmit(
  input: UseReviewSubmitInput,
): UseReviewSubmitValue {
  const { t } = useTranslation();
  const {
    action,
    previewAction,
    briefId,
    outcome,
    comments,
    unplacedDrafts,
    getReviewComment,
    consumeReviewComment,
    markSubmitted,
    recordSubmittedReview,
    announce,
    invalidateConversation,
    closeSubmit,
    resetOutcome,
    blockedExternally,
    trackWrite,
    flowStore,
    viewerIsAuthor,
  } = input;
  const [pending, setPending] = useState(false);
  const [unconfirmedPreviewId, setUnconfirmedPreviewId] = useState<string>();
  const submitError = useStore(flowStore, (state) => state.submitError);
  const submitNote = useStore(flowStore, (state) => state.submitNote);
  // Synchronous double-click guard: state updates are async, a ref is not.
  const inFlight = useRef(false);
  // Ids collide across revisions, so settle-time writes compare the click-time
  // briefId against this ref. The durable snapshot write stays unconditional.
  const currentBriefIdRef = useCommittedRef(briefId);
  // A return to the same brief builds a new flow store, so settle-time copy
  // goes to the store the screen holds now, not the one from the click.
  const currentFlowStoreRef = useCommittedRef(flowStore);

  const ownVerdict =
    viewerIsAuthor &&
    outcome !== undefined &&
    outcome !== ReviewOutcomes.COMMENT;
  const authorBlock = ownVerdict ? t("review.submitResult.ownPr") : undefined;
  const blockedReasonWith = useCallback(
    (reviewComment: string, reviewBody = reviewComment) =>
      blockedExternally ??
      authorBlock ??
      submitBlockedReason(t, {
        outcome,
        comments,
        unplacedDrafts,
        reviewComment,
        reviewBody,
      }),
    [authorBlock, blockedExternally, comments, outcome, t, unplacedDrafts],
  );

  const submit = useCallback(
    (preview: PreviewReviewResponse) => {
      const cannotStart =
        action === undefined ||
        outcome === undefined ||
        preview.outcome !== outcome ||
        inFlight.current;
      if (cannotStart) {
        return;
      }
      // Guard against the CURRENT draft, read at click time, the modal's
      // rendered blocked state may lag the keystroke. The guard measures the
      // exact body the action sends; a check sends none.
      const checkOnly = preview.previewId === unconfirmedPreviewId;
      const reviewCommentAtClick = getReviewComment();
      const blockedReason = blockedReasonWith(
        reviewCommentAtClick,
        preview.body,
      );
      if (blockedReason !== undefined && !checkOnly) {
        return;
      }
      inFlight.current = true;
      setPending(true);
      const clickFlowActions = flowStore.getState().actions;
      clickFlowActions.setSubmitError("");
      clickFlowActions.setSubmitNote("");
      // Captured at click time: exactly this set ships, exactly this set flips.
      const drafts = listDraftComments(comments);
      const unplacedAtClick = listUnplacedDrafts(unplacedDrafts);
      const draftIds = [...drafts, ...unplacedAtClick].map((draft) => draft.id);
      const briefCurrent = () => currentBriefIdRef.current === briefId;
      const readFlowActions = () =>
        currentFlowStoreRef.current.getState().actions;
      const fail = (copy: string) => {
        // Announce regardless; render inline only on the originating brief.
        if (briefCurrent()) {
          readFlowActions().setSubmitError(copy);
        }
        announce(copy);
      };
      const settleSubmitted = (result: SubmittedReview) => {
        // A delivered verdict is spent: never a repeat approval.
        const verdictDelivered = outcome !== ReviewOutcomes.COMMENT;
        if (briefCurrent()) {
          // One finished on GitHub never got the text and may lack comments:
          // the refetch below marks the ones it holds.
          if (!result.finishedOnGitHub) {
            // Consume first, or the next submit prefills already-posted text.
            consumeReviewComment(reviewCommentAtClick);
            markSubmitted(draftIds);
          }
          recordSubmittedReview(result.reviewId);
          if (verdictDelivered) {
            resetOutcome();
          }
        }
        closeSubmit();
        invalidateConversation?.();
        if (result.commentsFolded > 0) {
          const folded = describeFoldedComments(
            t,
            result.commentsFolded,
            result.commentsTotal,
          );
          if (briefCurrent()) {
            readFlowActions().setSubmitNote(folded.note);
          }
          announce(folded.announcement);
        } else {
          announce(t("review.submitResult.posted"));
        }
      };
      void trackWrite(async () => {
        try {
          // Once GitHub reports the review created, a local failure must never
          // render as "nothing was posted".
          let result: SubmitReviewResult;
          try {
            const { previewId } = preview;
            result = await action(
              checkOnly ? { previewId, checkOnly } : { previewId },
            );
          } catch {
            result = { kind: SubmitReviewResultKinds.INDETERMINATE };
          }
          setUnconfirmedPreviewId((checked) => {
            const unsettled =
              isDeliveryUnknown(result) ||
              (checked === preview.previewId &&
                UNSETTLED_CHECKS.has(result.kind));
            return unsettled ? preview.previewId : undefined;
          });
          if (result.kind === SubmitReviewResultKinds.SUBMITTED) {
            settleSubmitted(result);
          } else {
            const message = t(CONFIRM_FAILURE_KEYS[result.kind]);
            fail(message);
          }
        } finally {
          inFlight.current = false;
          setPending(false);
        }
      });
    },
    [
      action,
      announce,
      blockedReasonWith,
      briefId,
      closeSubmit,
      comments,
      consumeReviewComment,
      currentBriefIdRef,
      currentFlowStoreRef,
      flowStore,
      getReviewComment,
      invalidateConversation,
      markSubmitted,
      outcome,
      recordSubmittedReview,
      resetOutcome,
      trackWrite,
      unconfirmedPreviewId,
      unplacedDrafts,
      t,
    ],
  );

  const previewReview: PreviewReviewAction | undefined =
    previewAction &&
    (async (request) => {
      const result = await previewAction(
        unconfirmedPreviewId === undefined
          ? request
          : { ...request, unconfirmedPreviewId },
      );
      if (isUnconfirmedSettled(result)) {
        setUnconfirmedPreviewId(undefined);
      }
      return result;
    });

  const clearError = useCallback(
    () => flowStore.getState().actions.setSubmitError(""),
    [flowStore],
  );

  return {
    available: action !== undefined,
    pending,
    blockedReasonWith,
    error: submitError === "" ? null : submitError,
    unconfirmedPreviewId,
    note: submitNote === "" ? null : submitNote,
    submit,
    previewReview,
    clearError,
  };
}
