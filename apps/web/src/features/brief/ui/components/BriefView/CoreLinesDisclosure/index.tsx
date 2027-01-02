import { useTranslation } from "react-i18next";
import { useId, useRef, type ReactNode } from "react";

import { Callout } from "@web/components/Callout";
import { useCalloutAnchor } from "@web/components/Callout/useCalloutAnchor";
import { LocSign, LocSigns } from "@web/components/LocSign";
import styles from "./CoreLinesDisclosure.module.scss";

export interface CoreLinesDisclosureProps {
  /** Core-chunk derived-line sums at the trigger's scope. */
  coreAdded: number;
  coreDeleted: number;
  /** The matching all-chunks derived-line sums. */
  allAdded: number;
  allDeleted: number;
  /** Visible trigger content: its text IS the button's accessible name. */
  children: ReactNode;
  /** Styles the wrapper span: the consumer's layout slot (flex item). */
  className?: string | undefined;
  /** Styles the trigger button; the consumer owns the content's look. */
  triggerClassName?: string | undefined;
}

/**
 * The core-lines mini panel: both line scopes plus the derivation caveat,
 * anchored to a real-button trigger in the RiskChipDisclosure grammar:
 * hover previews (mouse only), click is canonical for touch, keyboard focus
 * opens, and the Callout's Escape dismisses without reaching page shortcuts.
 */
export function CoreLinesDisclosure({
  coreAdded,
  coreDeleted,
  allAdded,
  allDeleted,
  children,
  className,
  triggerClassName,
}: CoreLinesDisclosureProps) {
  const { t } = useTranslation();
  const { anchor, place, arm, disarm } = useCalloutAnchor();
  // Hover-open must anchor the BUTTON: in the header stats grid the wrapper
  // span is display:contents (no box), so its rect would place the callout
  // at the viewport origin.
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const detailId = useId();
  return (
    // Hover EXIT is owned by Callout's safePolygon (its onClose): closing on
    // this span's mouseleave would kill the portal'd callout before the
    // pointer can travel into it.
    <span
      className={className}
      onPointerEnter={(event) => arm(event, triggerRef.current ?? undefined)}
      onPointerLeave={disarm}
    >
      {/* oxlint-disable-next-line house/no-raw-button -- headless zero-specificity trigger wrapper: the child carries the visuals */}
      <button
        ref={triggerRef}
        aria-controls={anchor ? detailId : undefined}
        aria-describedby={anchor ? detailId : undefined}
        aria-expanded={anchor !== undefined}
        className={
          triggerClassName
            ? `${styles["trigger"]} ${triggerClassName}`
            : styles["trigger"]
        }
        data-state={anchor !== undefined ? "open" : "closed"}
        data-testid="core-lines-disclosure"
        type="button"
        onClick={(event) => {
          place(anchor === undefined ? event.currentTarget : undefined);
        }}
        // Keyboard-only open: a mouse click focuses the button in some
        // browsers, and a plain focus-open there would fight the click
        // toggle (open on focus, immediately closed by the click).
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) {
            place(event.currentTarget);
          }
        }}
        onBlur={() => place(undefined)}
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
          <span className={styles["panel"]} id={detailId}>
            <dl className={styles["rows"]}>
              <dt>{t("brief.coreLines.core")}</dt>
              <dd>
                <LocSign sign={LocSigns.ADD} count={coreAdded} />{" "}
                <LocSign sign={LocSigns.DEL} count={coreDeleted} />
              </dd>
              <dt>{t("brief.coreLines.allLines")}</dt>
              <dd>
                <LocSign sign={LocSigns.ADD} count={allAdded} />{" "}
                <LocSign sign={LocSigns.DEL} count={allDeleted} />
              </dd>
            </dl>
            <span className={styles["caveat"]}>
              {t("brief.coreLines.caveat")}
            </span>
          </span>
        </Callout>
      ) : null}
    </span>
  );
}
