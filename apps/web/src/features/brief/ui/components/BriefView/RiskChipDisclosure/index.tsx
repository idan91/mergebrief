import { useId, type ReactNode } from "react";

import { Callout } from "@web/components/Callout";
import { useCalloutAnchor } from "@web/components/Callout/useCalloutAnchor";
import styles from "./RiskChipDisclosure.module.scss";

export interface RiskChipDisclosureProps {
  /** The chip itself (a RiskBadge), rendered inside the disclosure button.
   * Its text IS the button's accessible name; never override it. */
  children: ReactNode;
  /** Expansion content shown in the anchored callout. */
  detail: ReactNode;
}

/**
 * Keyboard/touch-accessible expansion for a risk chip: hover previews stay,
 * but the canonical affordance is a real button, because a `title` tooltip is
 * unreachable for sighted keyboard and touch users.
 */
export function RiskChipDisclosure({
  children,
  detail,
}: RiskChipDisclosureProps) {
  const { anchor, place, arm, disarm } = useCalloutAnchor();
  const detailId = useId();
  return (
    // Hover EXIT is owned by Callout's safePolygon (its onClose): closing on
    // this span's mouseleave would kill the portal'd callout before the
    // pointer can travel into it.
    <span
      className={styles["root"]}
      onPointerEnter={(event) => arm(event, event.currentTarget)}
      onPointerLeave={disarm}
    >
      {/* oxlint-disable-next-line house/no-raw-button -- reset wrapper making the inner chip interactive: component chrome would double it */}
      <button
        aria-controls={anchor ? detailId : undefined}
        aria-describedby={anchor ? detailId : undefined}
        aria-expanded={anchor !== undefined}
        className={styles["chipButton"]}
        type="button"
        onClick={(event) => {
          place(anchor === undefined ? event.currentTarget : undefined);
        }}
      >
        {children}
      </button>
      {anchor ? (
        // Downwards: upwards lands under the sticky toolbar's controls.
        <Callout
          anchor={anchor}
          fit
          placement="bottom"
          onClose={() => place(undefined)}
        >
          <span className={styles["detail"]} id={detailId}>
            {detail}
          </span>
        </Callout>
      ) : null}
    </span>
  );
}
