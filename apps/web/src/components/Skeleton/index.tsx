import clsx from "clsx";
import type { ComponentPropsWithoutRef } from "react";

import { ScreenReaderOnly } from "../ScreenReaderOnly";
import { Rectangle } from "./Rectangle";
import styles from "./Skeleton.module.scss";
import { useReducedMotion } from "./useReducedMotion";
import { alignShine } from "./utils";

export interface SkeletonProps extends ComponentPropsWithoutRef<"div"> {
  /** What a screen reader hears while the shapes wait. Left out where the caller says it elsewhere. */
  label?: string;
  /** The band that sweeps across the shapes. On unless the reader asks for reduced motion. */
  shine?: boolean;
}

/**
 * The shapes of content that has not landed, laid out by its caller where the
 * real content will sit. A soft band sweeps across the whole block: the
 * shapes are drawn a second time inside it, on a layer marked
 * `data-layer="shine"`, where a shape takes stronger ink. A caller that draws
 * its own fills or edges clears them on that layer itself. Every skeleton on
 * the page sweeps in step.
 */
function SkeletonRoot({
  children,
  className,
  label,
  shine = true,
  ...rest
}: SkeletonProps) {
  const reducedMotion = useReducedMotion();
  const shining = shine && !reducedMotion;

  return (
    <div
      aria-busy="true"
      className={clsx(styles["skeleton"], className)}
      {...rest}
    >
      {label === undefined ? null : (
        <ScreenReaderOnly>{label}</ScreenReaderOnly>
      )}
      <div aria-hidden="true">{children}</div>
      {shining ? (
        <div
          aria-hidden="true"
          className={styles["shine"]}
          data-testid="skeleton-shine"
          onAnimationStart={(event) => {
            alignShine(event.currentTarget, event.timeStamp);
          }}
        >
          <div className={styles["track"]} data-layer="shine">
            {children}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export const Skeleton = Object.assign(SkeletonRoot, { Rectangle });
