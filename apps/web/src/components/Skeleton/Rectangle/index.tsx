import clsx from "clsx";
import type { CSSProperties } from "react";

import styles from "./Rectangle.module.scss";

/** A size `Rectangle` takes: a number and its unit, so a bare number never reaches the stylesheet. */
export type RectangleSize = `${number}${"rem" | "em" | "ch" | "px" | "%"}`;

interface RectangleStyle extends CSSProperties {
  "--rectangle-width": RectangleSize | undefined;
}

export interface RectangleProps {
  /** Without it the rectangle fills its room. */
  width?: RectangleSize;
  /** Where the size follows a breakpoint or a token: a class may set the box and its corner. */
  className?: string | undefined;
}

/**
 * One shape of a `Skeleton`: a rectangle in muted ink, stronger where the
 * skeleton's shine passes over it.
 */
export function Rectangle({ width, className }: RectangleProps) {
  const style: RectangleStyle = { "--rectangle-width": width };

  return (
    <span className={clsx(styles["rectangle"], className)} style={style} />
  );
}
