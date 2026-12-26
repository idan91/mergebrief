import { useTranslation } from "react-i18next";
import { UnknownValues } from "@web/utils/open-enum/types";
import type { ReviewPublicationData } from "../../publication/types";
import { reviewOutcomeLabel } from "../../utils/state";
import { formatDestination } from "./utils";
import styles from "./ReviewPublication.module.scss";

export interface ReviewPublicationProps {
  review: ReviewPublicationData;
}

export function ReviewPublication({ review }: ReviewPublicationProps) {
  const { t } = useTranslation();
  const label =
    review.outcome === UnknownValues.UNKNOWN
      ? t("review.submit.unknownOutcome")
      : reviewOutcomeLabel(t, review.outcome);
  const comments = review.comments.map((comment, index) => ({
    destination: formatDestination(comment),
    body: comment.body,
    index,
  }));
  return (
    <div className={styles["review"]}>
      <p>
        <strong>@{review.account}</strong> · {label}
      </p>
      <code>{review.head}</code>
      <p className={styles["words"]}>{review.body}</p>
      {comments.length === 0 ? (
        <p>{t("review.submit.noComments")}</p>
      ) : (
        <ul>
          {comments.map((comment) => (
            <li key={comment.index}>
              <code>{comment.destination}</code>
              <p className={styles["words"]}>{comment.body}</p>
            </li>
          ))}
        </ul>
      )}
      {review.fallbackBody ? (
        <details>
          <summary>{t("review.submit.fallback")}</summary>
          <p className={styles["words"]}>{review.fallbackBody}</p>
        </details>
      ) : null}
    </div>
  );
}
