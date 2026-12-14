import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { InboxReviewStates, type InboxReviewState } from "types/inbox";

import { Button, ButtonVariants } from "@web/components/Button";
import { Callout } from "@web/components/Callout";
import { useCalloutHover } from "@web/components/Callout/useCalloutHover";
import { IconButton, IconButtonSizes } from "@web/components/IconButton";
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
  const scopeId = useId();
  const scope = t("home.filters.countScope");
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [pinned, setPinned] = useState(false);
  const hover = useCalloutHover();

  function closeScope(): void {
    setPinned(false);
    hover.close();
  }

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
    <div className={styles["bar"]}>
      <div
        aria-describedby={scopeId}
        aria-label={t("home.filters.review")}
        className={styles["counts"]}
        role="group"
      >
        {buttons}
      </div>
      <span hidden id={scopeId}>
        {scope}
      </span>
      <IconButton
        aria-describedby={scopeId}
        className={styles["info"]}
        ref={setAnchor}
        label={t("home.filters.ariaLabelCountScope")}
        size={IconButtonSizes.MD}
        onBlur={closeScope}
        onClick={(event) => {
          if (pinned) {
            closeScope();
            return;
          }
          event.currentTarget.focus({ preventScroll: true });
          setPinned(true);
          hover.show();
        }}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) {
            hover.show();
          }
        }}
        onPointerEnter={hover.arm}
        onPointerLeave={hover.disarm}
      >
        <span aria-hidden="true">i</span>
      </IconButton>
      {hover.open && anchor ? (
        <Callout
          anchor={anchor}
          compact
          fit
          placement="bottom-end"
          onClose={(reason) => {
            const left = reason === "hover" || reason === "safe-polygon";
            if (!left || document.activeElement !== anchor) {
              closeScope();
            }
          }}
        >
          <Callout.Title>{scope}</Callout.Title>
        </Callout>
      ) : null}
    </div>
  );
}
