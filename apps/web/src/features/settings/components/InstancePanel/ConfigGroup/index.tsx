import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { InstanceConfigKey } from "types";

import { Icon } from "@web/components/Icon";
import type { InstanceConfigEntry } from "../../../types";
import { AdvancedSettings } from "../AdvancedSettings";
import type { SettingSaver } from "../setting-save/types";
import { SettingRows } from "../SettingRows";
import type { InstanceGroup } from "../types";
import { listPresentKeys } from "../utils";
import { ConfigRows } from "./ConfigRows";
import { EditedRow } from "./EditedRow";
import { resolveRowsLayout } from "./utils";
import styles from "./ConfigGroup.module.scss";

export interface ConfigGroupProps {
  group: InstanceGroup;
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>;
  /** The Instance settings revision the read is at, which an edited key's save names. */
  revision: string;
  /** The panel's one save, for the keys an Operator edits here. */
  saver: SettingSaver;
  /** Reads the config again; false when the read failed. */
  refreshConfig: () => Promise<boolean>;
  /** An editor drawn under the heading, ahead of the rows. */
  lead?: ReactNode;
}

/** A group under its heading: its editor, the keys this bundle could not hand to that editor as read-only rows, then one list of the keys an Operator edits with the advanced ones behind a disclosure. Only the keys the server sent. */
export function ConfigGroup({
  group,
  entries,
  revision,
  saver,
  refreshConfig,
  lead,
}: ConfigGroupProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const rows = listPresentKeys(group.keys, entries);
  const edited = listPresentKeys(group.editedKeys ?? [], entries);
  const advanced = listPresentKeys(group.advancedKeys ?? [], entries);
  const settingCount = edited.length + advanced.length;
  const rowsLayout = resolveRowsLayout(group);
  const empty = lead === undefined && rows.length === 0 && settingCount === 0;

  if (empty) {
    return null;
  }

  return (
    <section
      aria-labelledby={group.headingKey === undefined ? undefined : headingId}
      className={styles["group"]}
    >
      {group.headingKey === undefined ? undefined : (
        <h2 className={styles["heading"]} id={headingId}>
          {group.icon === undefined ? undefined : <Icon name={group.icon} />}
          {t(group.headingKey)}
        </h2>
      )}
      {lead}
      {rows.length > 0 ? (
        <ConfigRows layout={rowsLayout} rows={rows} />
      ) : undefined}
      {settingCount > 0 ? (
        <SettingRows>
          {edited.map((row) => (
            <EditedRow
              key={row.configKey}
              refreshConfig={refreshConfig}
              revision={revision}
              row={row}
              saver={saver}
            />
          ))}
          {advanced.length > 0 ? (
            <AdvancedSettings
              refreshConfig={refreshConfig}
              revision={revision}
              rows={advanced}
              saver={saver}
            />
          ) : undefined}
        </SettingRows>
      ) : undefined}
    </section>
  );
}
