import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PreviewReviewResponse } from "contract";
import type { ReviewOutcome } from "types";
import { useReviewActions } from "../../session/flow/provider";
import { PREVIEW_FAILURE_KEYS } from "../../publication/consts";
import type { PreviewReviewAction } from "../../publication/types";
import { SubmitReviewResultKinds } from "../../utils/types";

interface PreparedReview {
  words: string;
  review: PreviewReviewResponse;
}

export interface SubmitPreview {
  readonly prepare: () => Promise<void>;
  readonly discard: () => void;
  readonly includeReceipt: boolean;
  readonly setIncludeReceipt: (included: boolean) => void;
  readonly preview: PreviewReviewResponse | undefined;
  readonly error: string | undefined;
}

export function useReviewPreview(
  open: boolean,
  action: PreviewReviewAction | undefined,
  outcome: ReviewOutcome | undefined,
  words: string,
): SubmitPreview {
  const { t } = useTranslation();
  const { announce, announceQuietly, setSubmitError } = useReviewActions();
  const [includeReceipt, setIncludeReceipt] = useState(false);
  const [prepared, setPrepared] = useState<PreparedReview>();
  const [error, setError] = useState<string>();
  const current = useRef<symbol | undefined>(undefined);

  const discard = () => {
    current.current = undefined;
    setPrepared(undefined);
    setError(undefined);
  };

  useLayoutEffect(() => {
    if (!open) {
      discard();
      setIncludeReceipt(false);
    }
    return () => {
      current.current = undefined;
    };
  }, [open]);

  const prepare = async () => {
    if (!action || !outcome || current.current !== undefined) {
      return;
    }
    const token = Symbol();
    current.current = token;
    setSubmitError("");
    let message = t("review.submit.previewFailed");
    try {
      const result = await action({ outcome, body: words, includeReceipt });
      const delivered =
        !result.ok &&
        result.error.kind === SubmitReviewResultKinds.ALREADY_DELIVERED;
      if (current.current !== token) {
        // The server says this once, so going back must not lose it.
        if (delivered) {
          const told = t(PREVIEW_FAILURE_KEYS[result.error.kind]);
          setSubmitError(told);
          announce(told);
        }
        return;
      }
      if (result.ok) {
        setPrepared({ words, review: result.value });
        announceQuietly(t("review.submit.previewReady"));
        return;
      }
      message = t(PREVIEW_FAILURE_KEYS[result.error.kind]);
    } catch {
      if (current.current !== token) {
        return;
      }
    }
    setError(message);
    announce(message);
  };
  const changed =
    prepared !== undefined &&
    (prepared.words !== words || prepared.review.outcome !== outcome);
  return {
    prepare,
    discard,
    includeReceipt,
    setIncludeReceipt,
    preview: changed ? undefined : prepared?.review,
    error: changed ? t("review.submit.previewChanged") : error,
  };
}
