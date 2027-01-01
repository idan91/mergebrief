import type { ReactNode } from "react";

import { GhostMark } from "../GhostMark";
import { MarkLoader } from "../MarkLoader";
import { MarkLoaderSizes, MarkLoaderTones } from "../MarkLoader/types";
import styles from "./EmptyBlock.module.scss";

export interface EmptyBlockProps {
  /** The heading element at the level the screen's structure gives it. */
  heading: ReactNode;
  detail?: string | undefined;
  /** A quieter second line under the detail: a count, a time, a caveat. */
  note?: string | undefined;
  action?: ReactNode;
  /** The state is in motion: the brand's mark loader leads the block. */
  busy?: boolean;
  /** The ghost mark leads the block. Ignored while busy. */
  ghostMark?: boolean;
  /** The block stands where a list would be: framed like the list, its content centred. */
  panel?: boolean;
}

/** A quiet block where content would be: what is missing, why, and one way on. */
export function EmptyBlock({
  heading,
  detail,
  note,
  action,
  busy = false,
  ghostMark = false,
  panel = false,
}: EmptyBlockProps) {
  let lead: ReactNode = null;
  if (busy) {
    lead = (
      <MarkLoader
        size={MarkLoaderSizes.LG}
        testId="empty-block-loader"
        tone={MarkLoaderTones.BRAND}
      />
    );
  } else if (ghostMark) {
    lead = <GhostMark />;
  }

  const hasAction = action !== undefined && action !== null;
  const variant = panel ? "panel" : undefined;

  return (
    <div
      className={styles["block"]}
      data-testid="empty-block"
      data-variant={variant}
    >
      {lead}
      {heading}
      {detail === undefined ? null : (
        <p className={styles["detail"]}>{detail}</p>
      )}
      {note === undefined ? null : <p className={styles["note"]}>{note}</p>}
      {hasAction ? <div className={styles["action"]}>{action}</div> : null}
    </div>
  );
}
