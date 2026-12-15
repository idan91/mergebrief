import type { OpenChangeReason } from "@floating-ui/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { InboxReviewState } from "types/inbox";

import { Callout } from "@web/components/Callout";
import { useCalloutHover } from "@web/components/Callout/useCalloutHover";
import { IconButton, IconButtonSizes } from "@web/components/IconButton";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { ReviewMark } from "@web/components/ReviewMark";
import { UnknownValues, type UnknownValue } from "@web/utils/open-enum/types";
import { readReviewStateTip } from "./utils";
import styles from "./RowMark.module.scss";

export interface RowMarkProps {
  /** Absent for the viewer's own pull request. */
  reviewState: InboxReviewState | UnknownValue | undefined;
}

export function RowMark({ reviewState }: RowMarkProps) {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const hover = useCalloutHover();
  const tip = readReviewStateTip(t, reviewState);
  if (reviewState === UnknownValues.UNKNOWN || tip === undefined) {
    return (
      <span
        aria-hidden="true"
        className={styles["mark"]}
        data-review={UnknownValues.UNKNOWN}
        data-testid="inbox-row-mark"
      />
    );
  }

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
        className={styles["mark"]}
        data-review={reviewState ?? "yours"}
        data-testid="inbox-row-mark"
        label={tip}
        ref={setAnchor}
        size={IconButtonSizes.MD}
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
        {reviewState === undefined ? (
          <Icon name={IconNames.USER} />
        ) : (
          <ReviewMark size={IconSizes.LG} state={reviewState} />
        )}
      </IconButton>
      {hover.open && anchor !== null ? (
        <Callout anchor={anchor} compact fit onClose={handleClose}>
          <Callout.Title>{tip}</Callout.Title>
        </Callout>
      ) : null}
    </>
  );
}
