import type { ReactNode } from "react";
import { Trans } from "react-i18next";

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
  /** The config file's dotted key still set for this key, which is no longer read. */
  leftover?: string | undefined;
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
  leftover,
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
        {leftover === undefined ? undefined : (
          <p className={styles["leftover"]}>
            <Trans
              components={[
                <code key="line" className={styles["line"]}>
                  {leftover}
                </code>,
              ]}
              i18nKey="instance.leftover"
            />
          </p>
        )}
      </div>
      <div className={styles["control"]}>{children}</div>
      {below === undefined ? undefined : (
        <div className={styles["below"]}>{below}</div>
      )}
    </div>
  );
}
