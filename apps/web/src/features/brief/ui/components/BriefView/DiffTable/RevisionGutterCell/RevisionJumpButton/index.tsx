import { scrollDescribedCallout } from "@web/components/Callout/utils";
import type { RailTarget } from "../../types";

import {
  comparisonRunKey,
  REVISION_JUMP_ATTR,
} from "../../../../../../model/comparison/runs";

export interface RevisionJumpButtonProps {
  target: RailTarget;
  descriptionId: string | undefined;
  label: string;
  isStart: boolean;
  isJump: boolean;
  /** The gutter's own class: its focus ring lights the sibling rail. */
  className: string | undefined;
  onRailEnter: (target: RailTarget, el: HTMLElement) => void;
  onRailLeave: (el: HTMLElement) => void;
}

/** Continuation rows are tappable without adding a Tab stop per line. */
export function RevisionJumpButton({
  target,
  label,
  descriptionId,
  isStart,
  isJump,
  className,
  onRailEnter,
  onRailLeave,
}: RevisionJumpButtonProps) {
  const jumpKey = isJump ? comparisonRunKey(target.run) : undefined;
  const tabIndex = isStart ? undefined : -1;

  return (
    // oxlint-disable-next-line house/no-raw-button -- invisible gutter overlay: the hit area is not the visual element
    <button
      className={className}
      {...{ [REVISION_JUMP_ATTR]: jumpKey }}
      type="button"
      tabIndex={tabIndex}
      aria-label={label}
      aria-describedby={descriptionId}
      onKeyDown={scrollDescribedCallout}
      onMouseEnter={(event) => onRailEnter(target, event.currentTarget)}
      onFocus={(event) => onRailEnter(target, event.currentTarget)}
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true });
        onRailEnter(target, event.currentTarget);
      }}
      onBlur={(event) => onRailLeave(event.currentTarget)}
    />
  );
}
