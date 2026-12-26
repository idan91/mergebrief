import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@web/components/Button";
import { ReviewPublication } from "@web/features/review";
import type { SharedReviewsPlan } from "../types";
import styles from "./SharedReviewHistory.module.scss";

export interface SharedReviewHistoryProps {
  conversationOpen: boolean;
  plan: SharedReviewsPlan;
}

export function SharedReviewHistory({
  plan,
  conversationOpen,
}: SharedReviewHistoryProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  const query = useQuery({
    ...plan.queryOptions,
    enabled: conversationOpen && open,
  });
  const reviews = query.data?.reviews.map((review) => ({
    review,
    href: plan.url
      ? `${plan.url}#pullrequestreview-${review.reviewId}`
      : undefined,
    label: t("review.submit.reviewLink", { id: review.reviewId }),
  }));
  let content;
  if (query.isFetching) {
    content = <p role="status">{t("review.submit.historyPending")}</p>;
  } else if (query.isError) {
    content = <p role="alert">{t("review.submit.historyFailed")}</p>;
  } else if (reviews?.length === 0) {
    content = <p role="status">{t("review.submit.historyEmpty")}</p>;
  } else {
    content = reviews?.map(({ review, href, label }) => (
      <article key={review.reviewId}>
        <h3>{href ? <a href={href}>{label}</a> : label}</h3>
        <ReviewPublication review={review} />
      </article>
    ));
  }
  return (
    <div className={styles["history"]}>
      <Button
        variant="quiet"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {t("review.submit.sharedReviews")}
      </Button>
      <div hidden={!open} id={id}>
        {content}
      </div>
    </div>
  );
}
