import { ConfigRow } from "../../ConfigRow";
import type { PresentKey } from "../../types";
import styles from "./ConfigRows.module.scss";

export interface ConfigRowsProps {
  rows: readonly PresentKey[];
}

export function ConfigRows({ rows }: ConfigRowsProps) {
  return (
    <dl className={styles["rows"]}>
      {rows.map(({ configKey, entry }) => (
        <ConfigRow key={configKey} configKey={configKey} entry={entry} />
      ))}
    </dl>
  );
}
