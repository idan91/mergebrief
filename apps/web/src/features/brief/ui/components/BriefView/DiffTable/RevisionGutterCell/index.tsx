import type { TFunction } from "i18next";
import { DiffLineKinds } from "types";
import type { DiffLine } from "@web/utils/diffTokens/types";
import type { RailSide, RailView, RailTarget } from "../types";
import styles from "./RevisionGutterCell.module.scss";
import { RevisionJumpButton } from "./RevisionJumpButton";

export interface RevisionGutterCellProps {
  t: TFunction;
  descriptionId: string | undefined;
  rail: RailView;
  line: DiffLine | undefined;
  onRailEnter: (target: RailTarget, el: HTMLElement) => void;
  onRailLeave: (el: HTMLElement) => void;
  /** The row sits inside a sibling span; the gutter carries the frame's edge. */
  spanned?: boolean | undefined;
  /** The split seam draws its own rule; absent is the table's edge. */
  placement?: RailSide | undefined;
}

export function RevisionGutterCell({
  rail,
  descriptionId,
  t,
  line,
  onRailEnter,
  onRailLeave,
  spanned = false,
  placement,
}: RevisionGutterCellProps) {
  const { run, isStart, isEnd, isJump } = rail;
  const spanAttribute = spanned ? "" : undefined;
  if (!run || !line) {
    return (
      // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- empty structural cell keeps the numbers aligned on unmarked rows
      <td
        className={styles["gutter"]}
        data-gutter=""
        data-placement={placement}
        data-span={spanAttribute}
      />
    );
  }
  const removed = line.kind === DiffLineKinds.DEL;
  const side = t(removed ? "brief.diff.colOld" : "brief.diff.colNew");
  const number = removed ? line.oldLine : line.newLine;
  const location = number === undefined ? side : `${side} ${String(number)}`;
  const target = { run, location, line, placement };
  const railKey =
    run.kind === "removed" ? "brief.diff.railRemoved" : "brief.diff.railNew";
  const label = t(railKey, { count: run.rowIndexes.length });
  const accessibleName = `${label} ${location}`;
  return (
    <td
      className={styles["gutter"]}
      data-gutter=""
      data-placement={placement}
      data-rev={run.kind}
      data-span={spanAttribute}
    >
      <RevisionJumpButton
        className={styles["railButton"]}
        onRailEnter={onRailEnter}
        onRailLeave={onRailLeave}
        target={target}
        descriptionId={descriptionId}
        label={accessibleName}
        isStart={isStart}
        isJump={isJump}
      />
      <span
        className={styles["rail"]}
        data-end={isEnd ? "" : undefined}
        data-start={isStart ? "" : undefined}
        aria-hidden="true"
      />
    </td>
  );
}
