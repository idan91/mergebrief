import type { ReactNode } from "react";

import styles from "./SettingRow.module.scss";

export interface SettingRowProps {
  label: string;
  /** One line under the label that says what the setting does. */
  hint: string;
  /** The id of the control the label names. */
  controlId: string;
  /** The label's own id, for a control that names itself by it. */
  labelId?: string | undefined;
  /** The hint's id, for the control to name as its description. */
  hintId: string;
  /** The control. */
  children: ReactNode;
  /** What the row says and offers under the control: its save, or what the last save did. */
  below?: ReactNode;
}

/** One key an Operator edits on the page: its label and hint beside its control, on the grid the read-only rows use. */
export function SettingRow({
  label,
  hint,
  controlId,
  labelId,
  hintId,
  children,
  below,
}: SettingRowProps) {
  return (
    <div className={styles["row"]}>
      <div className={styles["text"]}>
        <label className={styles["label"]} htmlFor={controlId} id={labelId}>
          {label}
        </label>
        <p className={styles["hint"]} id={hintId}>
          {hint}
        </p>
      </div>
      <div className={styles["control"]}>{children}</div>
      {below === undefined ? undefined : (
        <div className={styles["below"]}>{below}</div>
      )}
    </div>
  );
}
