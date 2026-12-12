import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { InstanceConfigKey } from "types";

import type { InstanceConfigEntry } from "../../../types";
import { ConfigRow } from "../ConfigRow";
import type { InstanceGroup } from "../types";
import styles from "./ConfigGroup.module.scss";

export interface ConfigGroupProps {
  group: InstanceGroup;
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>;
}

interface PresentKey {
  readonly configKey: InstanceConfigKey;
  readonly entry: InstanceConfigEntry;
}

function listPresentKeys(
  keys: readonly InstanceConfigKey[],
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>,
): readonly PresentKey[] {
  return keys.flatMap((configKey) => {
    const entry = entries.get(configKey);
    return entry === undefined ? [] : [{ configKey, entry }];
  });
}

export interface ConfigRowsProps {
  rows: readonly PresentKey[];
}

function ConfigRows({ rows }: ConfigRowsProps) {
  return (
    <dl className={styles["rows"]}>
      {rows.map(({ configKey, entry }) => (
        <ConfigRow key={configKey} configKey={configKey} entry={entry} />
      ))}
    </dl>
  );
}

/** A group's rows, the advanced ones behind a disclosure; only the keys the server sent. */
export function ConfigGroup({ group, entries }: ConfigGroupProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const rows = listPresentKeys(group.keys, entries);
  const advanced = listPresentKeys(group.advancedKeys ?? [], entries);

  if (rows.length === 0 && advanced.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby={group.headingKey === undefined ? undefined : headingId}
      className={styles["group"]}
    >
      {group.headingKey === undefined ? undefined : (
        <h2 className={styles["heading"]} id={headingId}>
          {t(group.headingKey)}
        </h2>
      )}
      {rows.length > 0 ? <ConfigRows rows={rows} /> : undefined}
      {advanced.length > 0 ? (
        <details className={styles["advanced"]}>
          <summary className={styles["summary"]}>
            {t("instance.groups.advanced")}
          </summary>
          <ConfigRows rows={advanced} />
        </details>
      ) : undefined}
    </section>
  );
}
