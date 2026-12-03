import clsx from "clsx";

import styles from "./Box.module.scss";

export interface BoxProps {
  receipt: boolean;
  open: boolean;
  className?: string | undefined;
}

export function Box({ receipt, open, className }: BoxProps) {
  return (
    <div
      className={clsx(styles["box"], className)}
      data-state={open ? "open" : "closed"}
      data-variant={receipt ? "receipt" : undefined}
    >
      <p className={className ?? styles["fallback"]} />
    </div>
  );
}
