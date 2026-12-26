import type { ReviewOutcome } from "types";
import type { PreviewReviewResponse } from "contract";
import type { PreviewReviewAction } from "../../publication/types";
import { useReviewPreview } from "./useReviewPreview";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { useReviewActions, useReviewFlow } from "../../session/flow/provider";
import type { UnresolvedItem } from "../../utils/state";
import { usePerOpenState } from "./usePerOpenState";
import { deriveSubmitGate } from "./utils";

export interface SubmitModalFacadeParams {
  open: boolean;
  unresolvedItems: UnresolvedItem[];
  submit: (preview?: PreviewReviewResponse) => void;
  outcome: ReviewOutcome | undefined;
  previewReview: PreviewReviewAction | undefined;
  submitPending: boolean;
  blockedReasonOverride: string | undefined;
  blockedReasonWith:
    | ((reviewComment: string, reviewBody?: string) => string | undefined)
    | undefined;
  submitError: string | null;
  submitNote: string | null;
  unconfirmedPreviewId: string | undefined;
  staleHead: boolean;
}

/** The modal's per-open view state, the review comment draft and the Submit gate. */
export function useSubmitModalFacade({
  open,
  unresolvedItems,
  submit,
  outcome,
  previewReview,
  submitPending,
  blockedReasonOverride,
  blockedReasonWith,
  submitError,
  submitNote,
  unconfirmedPreviewId,
  staleHead,
}: SubmitModalFacadeParams) {
  const { t } = useTranslation();
  const outcomeGroupName = useId();
  const reviewComment = useReviewFlow((state) => state.reviewComment);
  const { setReviewComment, announceQuietly } = useReviewActions();
  const perOpen = usePerOpenState(open, unresolvedItems, staleHead);
  const { view, setView, ackStale, setAckStale, setSubmitTried } = perOpen;

  const publication = useReviewPreview(
    open,
    previewReview,
    outcome,
    reviewComment,
  );
  const previewing = view === "preview";
  const checking =
    publication.preview !== undefined &&
    publication.preview.previewId === unconfirmedPreviewId;
  // The review is already sent, so a head that moved since has no say in it.
  const staleUnacked = staleHead && !ackStale && !checking;
  const gate = deriveSubmitGate({
    reviewComment,
    blockedReasonOverride,
    blockedReasonWith: () =>
      blockedReasonWith?.(reviewComment, publication.preview?.body),
    staleUnacked,
    submitPending,
    submitError: publication.error ?? submitError,
    submitNote,
    copy: {
      uploadPending: t("shell.attach.waitForUpload"),
      receiptUploadPending: t("review.submit.receiptUploadPending"),
      staleWarning: t("review.submit.staleWarning"),
      receiptStaleWarning: t("review.submit.receiptStaleWarning"),
    },
  });
  const refusal =
    view !== "verdict" ? gate.receiptRefusal : gate.verdictRefusal;

  // A refused try says why each time; the shown reason is no live region.
  const attemptSubmit = () => {
    setSubmitTried(true);
    if (!gate.disabled) {
      if (previewReview === undefined) {
        submit();
      } else if (!previewing) {
        setView("preview");
        void publication.prepare();
      } else if (publication.preview && (checking || !submitError)) {
        submit(publication.preview);
      }
    } else if (refusal !== undefined) {
      announceQuietly(refusal);
    }
  };

  return {
    view,
    headingRef: perOpen.headingRef,
    includeReceipt: publication.includeReceipt,
    setIncludeReceipt: publication.setIncludeReceipt,
    preview: publication.preview,
    advisoryItems: perOpen.advisoryItems,
    reasonShown: perOpen.submitTried,
    outcomeGroupName,
    reviewComment,
    setReviewComment,
    staleAck: { head: staleHead, acked: ackStale, setAcked: setAckStale },
    submitAffordance: {
      preview: previewReview !== undefined && !previewing,
      checking,
      disabled: gate.disabled,
      pending: submitPending,
      describedBy: gate.describedBy,
      attempt: attemptSubmit,
    },
    verdictStatus: gate.verdictStatus,
    receiptStatus: gate.receiptStatus,
    receiptStaleWarning: gate.receiptStaleWarning,
    showVerdict: () => {
      publication.discard();
      setView("verdict");
    },
    showReceipt: () => setView("receipt"),
  };
}
