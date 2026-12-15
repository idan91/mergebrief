import { useTranslation } from "react-i18next";
import { InboxReviewStates, type InboxReviewState } from "types/inbox";

import { Button, ButtonVariants } from "@web/components/Button";
import { ReviewMark } from "@web/components/ReviewMark";
import {
  REVIEW_MARK_ORDER,
  ReviewMarkLabelKeys,
} from "@web/components/ReviewMark/consts";
import type { InboxCounts } from "../../types";
import styles from "./ReviewCounts.module.scss";

export interface ReviewCountsProps {
  counts: InboxCounts;
  reviews: readonly InboxReviewState[];
  onChoose: (state: InboxReviewState) => void;
}

export function ReviewCounts({ counts, reviews, onChoose }: ReviewCountsProps) {
  const { t } = useTranslation();
  const buttons = REVIEW_MARK_ORDER.map((state) => {
    const count =
      state === InboxReviewStates.IN_PROGRESS
        ? counts.inProgress
        : counts[state];
    const label =
      state === InboxReviewStates.UPDATED
        ? t("shell.marks.updatedShort")
        : t(ReviewMarkLabelKeys[state]);
    const pressed = reviews.includes(state);

    return (
      <Button
        aria-pressed={pressed}
        className={styles["count"]}
        key={state}
        variant={ButtonVariants.GHOST}
        onClick={() => onChoose(state)}
      >
        <span className={styles["label"]}>
          <ReviewMark state={state} />
          {label}
        </span>
        <strong>{count}</strong>
      </Button>
    );
  });

  return (
    <div
      aria-label={t("home.filters.review")}
      className={styles["counts"]}
      role="group"
    >
      {buttons}
    </div>
  );
}
