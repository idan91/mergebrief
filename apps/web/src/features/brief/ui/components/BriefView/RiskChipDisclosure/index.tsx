import {
  useEffect,
  useEffectEvent,
  useId,
  useState,
  type ReactNode,
} from "react";

import { Callout } from "@web/components/Callout";
import { useCalloutRest } from "@web/components/Callout/useCalloutRest";
import { isInsideCallout } from "@web/components/Callout/utils";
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
  const [anchor, setAnchor] = useState<Element | null>(null);
  const rest = useCalloutRest();
  const detailId = useId();
  // A click or a dismissal outranks a hover still counting: its rest must
  // not undo what they decided.
  const placeCallout = (next: Element | null) => {
    rest.disarm();
    setAnchor(next);
  };
  const closeOnPageScroll = useEffectEvent((event: Event) => {
    if (!isInsideCallout(event.target)) {
      placeCallout(null);
    }
  });
  // Close on scroll: the portal'd panel repositions a frame late (stutter).
  useEffect(() => {
    if (anchor === null) {
      return;
    }
    const close = (event: Event) => closeOnPageScroll(event);
    window.addEventListener("scroll", close, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", close, { capture: true });
  }, [anchor]);
  return (
    // Hover EXIT is owned by Callout's safePolygon (its onClose): closing on
    // this span's mouseleave would kill the portal'd callout before the
    // pointer can travel into it.
    <span
      className={styles["root"]}
      onPointerEnter={(event) => {
        // Touch browsers synthesize mouseenter before click: a hover-open
        // there would be immediately toggled shut by the click. Hover
        // preview is a MOUSE affordance; touch/pen go through click.
        if (event.pointerType === "mouse") {
          const root = event.currentTarget;
          rest.arm(event, () => setAnchor(root));
        }
      }}
      onPointerLeave={rest.disarm}
    >
      {/* oxlint-disable-next-line house/no-raw-button -- reset wrapper making the inner chip interactive: component chrome would double it */}
      <button
        aria-controls={anchor ? detailId : undefined}
        aria-describedby={anchor ? detailId : undefined}
        aria-expanded={anchor !== null}
        className={styles["chipButton"]}
        type="button"
        onClick={(event) => {
          placeCallout(anchor === null ? event.currentTarget : null);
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
          onClose={() => placeCallout(null)}
        >
          <span className={styles["detail"]} id={detailId}>
            {detail}
          </span>
        </Callout>
      ) : null}
    </span>
  );
}
