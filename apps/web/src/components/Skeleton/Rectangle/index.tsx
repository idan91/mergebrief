import clsx from "clsx";
import type { CSSProperties } from "react";

import styles from "./Rectangle.module.scss";

interface RectangleStyle extends CSSProperties {
  "--rectangle-width": string | undefined;
  "--rectangle-height": string | undefined;
}

export interface RectangleProps {
  /** Any CSS length or percentage. Without it the rectangle fills its room. */
  width?: string | undefined;
  /** Any CSS length. Without it the rectangle is as tall as a line's bar. */
  height?: string | undefined;
  /** Where the size follows a breakpoint or a token: a class may set the box and its corner. */
  className?: string | undefined;
}

/**
 * One shape of a `Skeleton`: a rectangle in muted ink, stronger where the
 * skeleton's shine passes over it.
 */
export function Rectangle({ width, height, className }: RectangleProps) {
  const style: RectangleStyle = {
    "--rectangle-width": width,
    "--rectangle-height": height,
  };

  return (
    <span className={clsx(styles["rectangle"], className)} style={style} />
  );
}
