// A one-of-N choice control: native radios in a fieldset, so the browser
// supplies group semantics, one tab stop, and arrow-key movement. The inputs
// are visually hidden; the labels carry the chrome.
import {
  autoUpdate,
  flip,
  offset,
  shift,
  useFloating,
} from "@floating-ui/react";
import { useEffect, useId, useState } from "react";
import type { ValueOf } from "types/utils";

import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import styles from "./SegmentedControl.module.scss";

const TIP_GAP_PX = 6;
const VIEWPORT_MARGIN_PX = 8;

/** Horizontal weight of the options. */
export const SegmentedDensities = {
  COMPACT: "compact",
  ROOMY: "roomy",
  /** As tall as a form field beside it, and a finger's height on touch. */
  FIELD: "field",
} as const;
export type SegmentedDensity = ValueOf<typeof SegmentedDensities>;

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /**
   * Set when the option exists but cannot be chosen now. It stays FOCUSABLE
   * (`aria-disabled`, never `disabled`) so the reason is keyboard-reachable.
   */
  unavailableReason?: string | undefined;
  /** A tally the option names after its label, such as the rows it lists. */
  count?: number;
}

export interface SegmentedControlProps<T extends string> {
  /**
   * Radio-group name. Grouping is DOCUMENT-scoped, so this is suffixed with
   * the instance id and two mounts cannot merge into one group.
   */
  name: string;
  /** The group's accessible name. Rendered visibly when `showLegend`. */
  legend: string;
  showLegend?: boolean | undefined;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  className?: string | undefined;
  /** Horizontal weight; the two surfaces had different padding before. */
  density?: SegmentedDensity | undefined;
}

export function SegmentedControl<T extends string>({
  name,
  legend,
  showLegend = false,
  value,
  options,
  onChange,
  className,
  density = SegmentedDensities.COMPACT,
}: SegmentedControlProps<T>) {
  const groupId = useId();
  // Escape hides the shown reason until focus/pointer leaves and
  // re-enters (WAI-ARIA tooltip pattern).
  const [dismissedTip, setDismissedTip] = useState<string | null>(null);
  // State, not `:hover`: a touch tap on iOS fires mouseenter but never
  // focuses, so this is the only path to the reason there.
  const [hoveredTip, setHoveredTip] = useState<T | undefined>(undefined);

  const [focusedTip, setFocusedTip] = useState<T>();
  const activeTip = hoveredTip ?? focusedTip;
  const shownTip = activeTip === dismissedTip ? undefined : activeTip;
  useEffect(() => {
    if (shownTip === undefined) {
      return;
    }
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDismissedTip(shownTip);
      }
    };
    // Captured: a sheet around the control stops Escape before it bubbles here.
    window.addEventListener("keydown", dismissOnEscape, { capture: true });
    return () => {
      window.removeEventListener("keydown", dismissOnEscape, { capture: true });
    };
  }, [shownTip]);
  const { refs, floatingStyles } = useFloating({
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(TIP_GAP_PX),
      flip(),
      shift({ padding: VIEWPORT_MARGIN_PX }),
    ],
  });

  return (
    <fieldset className={className ?? styles["fieldset"]}>
      {showLegend ? (
        <legend className={styles["legend"]}>{legend}</legend>
      ) : (
        <ScreenReaderOnly as="legend">{legend}</ScreenReaderOnly>
      )}
      <div className={styles["group"]} data-density={density}>
        {options.map((option) => {
          const optionId = `${groupId}-${option.value}`;
          const reasonId = `${optionId}-reason`;
          const unavailable = option.unavailableReason !== undefined;
          const showTip = unavailable && shownTip === option.value;
          return (
            <span
              ref={showTip ? refs.setReference : undefined}
              className={styles["option"]}
              data-tip-dismissed={
                dismissedTip === option.value ? "true" : undefined
              }
              data-tip-open={activeTip === option.value ? "true" : undefined}
              key={option.value}
              onMouseEnter={() => {
                setHoveredTip(unavailable ? option.value : undefined);
              }}
              onMouseLeave={() => {
                setHoveredTip(undefined);
              }}
              onPointerLeave={() => {
                setDismissedTip(null);
              }}
            >
              <input
                aria-describedby={unavailable ? reasonId : undefined}
                aria-disabled={unavailable || undefined}
                checked={value === option.value}
                className="sr-only"
                id={optionId}
                name={`${name}-${groupId}`}
                type="radio"
                value={option.value}
                onFocus={() =>
                  setFocusedTip(unavailable ? option.value : undefined)
                }
                onBlur={() => {
                  setFocusedTip(undefined);
                  setDismissedTip(null);
                }}
                onChange={() => {
                  // Arrow keys can still select an unavailable option;
                  // refusing here reverts it on the next render.
                  if (!unavailable) {
                    onChange(option.value);
                  }
                }}
              />
              <label
                className={styles["label"]}
                data-state={value === option.value ? "active" : undefined}
                data-unavailable={unavailable || undefined}
                htmlFor={optionId}
              >
                {option.label}
                {option.count === undefined ? null : (
                  <>
                    {" "}
                    <span className={styles["count"]}>{option.count}</span>
                  </>
                )}
              </label>
              {unavailable ? (
                <span
                  ref={showTip ? refs.setFloating : undefined}
                  style={showTip ? floatingStyles : undefined}
                  className={styles["tip"]}
                  id={reasonId}
                  role="tooltip"
                >
                  {option.unavailableReason}
                </span>
              ) : null}
            </span>
          );
        })}
      </div>
    </fieldset>
  );
}
