import type { PointerEvent } from "react";

import { scrollDescribedCallout } from "@web/components/Callout/utils";
import { useTranslation } from "react-i18next";
import { DiffLineKinds } from "types";
import type { RailTarget } from "../../types";

import {
  comparisonRunKey,
  REVISION_JUMP_ATTR,
} from "../../../../../../model/comparison/runs";

export interface RevisionJumpButtonProps {
  run: RailTarget["run"];
  line: RailTarget["line"];
  placement: RailTarget["placement"];
  descriptionId: string | undefined;
  isStart: boolean;
  isJump: boolean;
  /** The gutter's own class: its focus ring lights the sibling rail. */
  className: string | undefined;
  onRailEnter: (target: RailTarget, el: HTMLElement) => void;
  /** A pointer came onto the button; a touch goes through its tap's click. */
  onRailRest: (event: PointerEvent<HTMLElement>, target: RailTarget) => void;
  onRailRestEnd: () => void;
  onRailLeave: (el: HTMLElement) => void;
}

/** Continuation rows are tappable without adding a Tab stop per line. */
export function RevisionJumpButton({
  run,
  line,
  placement,
  descriptionId,
  isStart,
  isJump,
  className,
  onRailEnter,
  onRailRest,
  onRailRestEnd,
  onRailLeave,
}: RevisionJumpButtonProps) {
  const { t } = useTranslation();
  const removed = line.kind === DiffLineKinds.DEL;
  const side = t(removed ? "brief.diff.colOld" : "brief.diff.colNew");
  const number = removed ? line.oldLine : line.newLine;
  const location = number === undefined ? side : `${side} ${String(number)}`;
  const target = { run, location, line, placement };
  const railKey =
    run.kind === "removed" ? "brief.diff.railRemoved" : "brief.diff.railNew";
  const label = t(railKey, { count: run.rowIndexes.length });
  const accessibleName = `${label} ${location}`;
  const jumpKey = isJump ? comparisonRunKey(run) : undefined;
  const tabIndex = isStart ? undefined : -1;

  return (
    // oxlint-disable-next-line house/no-raw-button -- invisible gutter overlay: the hit area is not the visual element
    <button
      className={className}
      {...{ [REVISION_JUMP_ATTR]: jumpKey }}
      type="button"
      tabIndex={tabIndex}
      aria-label={accessibleName}
      aria-describedby={descriptionId}
      onKeyDown={scrollDescribedCallout}
      onPointerEnter={(event) => onRailRest(event, target)}
      onPointerLeave={onRailRestEnd}
      onFocus={(event) => onRailEnter(target, event.currentTarget)}
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true });
        onRailEnter(target, event.currentTarget);
      }}
      onBlur={(event) => onRailLeave(event.currentTarget)}
    />
  );
}
