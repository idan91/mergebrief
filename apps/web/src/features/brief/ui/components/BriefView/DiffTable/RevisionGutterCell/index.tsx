import type { PointerEvent } from "react";

import type { DiffLine } from "@web/utils/diffTokens/types";
import type { RailSide, RailView, RailTarget } from "../types";
import styles from "./RevisionGutterCell.module.scss";
import { RevisionJumpButton } from "./RevisionJumpButton";

export interface RevisionGutterCellProps {
  descriptionId: string | undefined;
  rail: RailView;
  line: DiffLine | undefined;
  onRailEnter: (target: RailTarget, el: HTMLElement) => void;
  onRailRest: (event: PointerEvent<HTMLElement>, target: RailTarget) => void;
  onRailRestEnd: () => void;
  onRailLeave: (el: HTMLElement) => void;
  /** The row sits inside a sibling span; the gutter carries the frame's edge. */
  spanned?: boolean | undefined;
  /** The split seam draws its own rule; absent is the table's edge. */
  placement?: RailSide | undefined;
}

export function RevisionGutterCell({
  rail,
  descriptionId,
  line,
  onRailEnter,
  onRailRest,
  onRailRestEnd,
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
        onRailRest={onRailRest}
        onRailRestEnd={onRailRestEnd}
        onRailLeave={onRailLeave}
        run={run}
        line={line}
        placement={placement}
        descriptionId={descriptionId}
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
