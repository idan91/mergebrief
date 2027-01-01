import type { OpenChangeReason } from "@floating-ui/react";
import clsx from "clsx";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { InboxReviewState } from "types/inbox";

import { Callout } from "@web/components/Callout";
import { useCalloutHover } from "@web/components/Callout/useCalloutHover";
import { IconButton, IconButtonSizes } from "@web/components/IconButton";
import { IconSizes } from "@web/components/Icon/types";
import { ReviewMark } from "@web/components/ReviewMark";
import { ReviewMarkLabelKeys } from "@web/components/ReviewMark/consts";
import { UnknownValues, type UnknownValue } from "@web/utils/open-enum/types";
import styles from "./RowMark.module.scss";

const OWN_ROW_REVIEW = "yours";

export interface RowMarkProps {
  /** Absent for the viewer's own pull request. */
  reviewState: InboxReviewState | UnknownValue | undefined;
  className?: string | undefined;
}

/**
 * The review state's mark, named in a callout. The viewer's own pull request
 * and an unknown state have none: the slot stays, empty.
 */
export function RowMark({ reviewState, className }: RowMarkProps) {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const hover = useCalloutHover();
  const markClass = clsx(className, styles["mark"]);
  if (reviewState === undefined || reviewState === UnknownValues.UNKNOWN) {
    const emptyReview = reviewState ?? OWN_ROW_REVIEW;

    return (
      <span
        aria-hidden="true"
        className={markClass}
        data-review={emptyReview}
        data-testid="inbox-row-mark"
      />
    );
  }
  const tip = t(ReviewMarkLabelKeys[reviewState]);

  function handleClose(reason?: OpenChangeReason): void {
    // A tap can synthesize a mouse leave while the mark still has focus.
    const pointerLeft = reason === "hover" || reason === "safe-polygon";
    if (pointerLeft && document.activeElement === anchor) {
      return;
    }
    hover.close();
  }

  return (
    <>
      <IconButton
        className={markClass}
        data-review={reviewState}
        data-testid="inbox-row-mark"
        label={tip}
        ref={setAnchor}
        size={IconButtonSizes.SM}
        onBlur={hover.close}
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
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
        <ReviewMark size={IconSizes.LG} state={reviewState} />
      </IconButton>
      {hover.open && anchor !== null ? (
        <Callout anchor={anchor} compact fit onClose={handleClose}>
          <Callout.Title>{tip}</Callout.Title>
        </Callout>
      ) : null}
    </>
  );
}
