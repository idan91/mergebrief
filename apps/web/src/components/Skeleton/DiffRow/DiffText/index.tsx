import type { CSSProperties } from "react";

import { SkeletonSideKinds, type SkeletonSide } from "../../types";
import { NO_BREAK, NO_WRAPS } from "./consts";
import styles from "./DiffText.module.scss";
import { planWrapLines } from "./utils";

interface TextStyle extends CSSProperties {
  "--skeleton-indent": number;
  "--skeleton-columns": number;
  "--skeleton-token-first": number;
  "--skeleton-token-second": number;
}

interface WrapStyle extends CSSProperties {
  "--skeleton-line": number;
  "--skeleton-columns": number;
}

export interface DiffTextProps {
  side: SkeletonSide;
  /** Lines the row takes. */
  span: number;
  /** Columns the view's code cell wraps at. Left out where code never wraps. */
  columns: number | undefined;
}

/** One side's code: a bar from its indent, and a bar per line it wraps onto. */
export function DiffText({ side, span, columns }: DiffTextProps) {
  const style: TextStyle = {
    "--skeleton-indent": side.indent,
    "--skeleton-columns": Math.max(side.width - side.indent, 0),
    "--skeleton-token-first": side.breaks[0] ?? NO_BREAK,
    "--skeleton-token-second": side.breaks[1] ?? NO_BREAK,
  };
  const wrapsNothing =
    side.kind === SkeletonSideKinds.EMPTY || columns === undefined;
  const wraps = wrapsNothing
    ? NO_WRAPS
    : planWrapLines(side.width, span, columns);
  const wrapBars = wraps.map((wrap) => {
    const wrapStyle: WrapStyle = {
      "--skeleton-line": wrap.line,
      "--skeleton-columns": wrap.columns,
    };
    return { key: wrap.line, style: wrapStyle };
  });

  return (
    <span className={styles["text"]} data-variant={side.kind} style={style}>
      {wrapBars.map((bar) => (
        <i className={styles["wrap"]} key={bar.key} style={bar.style} />
      ))}
    </span>
  );
}
