import clsx from "clsx";

import styles from "./Box.module.scss";

export interface BoxProps {
  receipt: boolean;
  open: boolean;
}

export function Box({ receipt, open }: BoxProps) {
  const boxClassName = clsx(styles["box"], receipt && styles["receiptBox"]); // reports
  const panelClassName = open ? styles["open"] : styles["closed"]; // reports
  const rowClassName = clsx(styles.row, { [styles.active]: open }); // reports
  const tagClassName = open ? styles.tag : undefined; // reports

  return (
    <div className={boxClassName}>
      <p className={panelClassName} />
      <p className={rowClassName} />
      <p className={tagClassName} />
      <p
        className={open ? "" : styles.hint} // reports
      />
    </div>
  );
}
