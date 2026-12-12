import { ConfigRow } from "../../ConfigRow";
import { ConfigRowLayouts, type ConfigRowLayout } from "../../ConfigRow/types";
import type { PresentKey } from "../../types";
import styles from "./ConfigRows.module.scss";

export interface ConfigRowsProps {
  rows: readonly PresentKey[];
  /** Lines in a list, or a row of figures side by side. */
  layout?: ConfigRowLayout;
}

export function ConfigRows({
  rows,
  layout = ConfigRowLayouts.LINE,
}: ConfigRowsProps) {
  return (
    <dl className={styles["rows"]} data-layout={layout}>
      {rows.map(({ configKey, entry }) => (
        <ConfigRow
          key={configKey}
          configKey={configKey}
          entry={entry}
          layout={layout}
        />
      ))}
    </dl>
  );
}
