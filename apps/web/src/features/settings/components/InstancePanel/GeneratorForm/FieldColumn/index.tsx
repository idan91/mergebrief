import type { ReactNode } from "react";

import styles from "./FieldColumn.module.scss";

export interface FieldColumnProps {
  label: string;
  labelId: string;
  /** The control the label names; a field-shaped dropdown trigger is a button, which a label names too. */
  controlId: string;
  /** A button beside the control, such as a list's Refresh. */
  action?: ReactNode;
  /** A line under the control. */
  note?: ReactNode;
  children: ReactNode;
}

/** One of the form's fields: its label over its control, an action beside it and a note under it. */
export function FieldColumn({
  label,
  labelId,
  controlId,
  action,
  note,
  children,
}: FieldColumnProps) {
  return (
    <div className={styles["column"]}>
      <label className={styles["label"]} htmlFor={controlId} id={labelId}>
        {label}
      </label>
      <div className={styles["entry"]}>
        <div className={styles["control"]}>{children}</div>
        {action}
      </div>
      {note}
    </div>
  );
}
