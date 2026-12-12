import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { InstanceConfigKeys, type InstanceConfigKey } from "types";

import type { InstanceConfigEntry } from "../../../types";
import { AdvancedSettings } from "../AdvancedSettings";
import { ConfigRow } from "../ConfigRow";
import { DailyCapEditor } from "../DailyCapEditor";
import { readSavedCap } from "../DailyCapEditor/utils";
import { DraftWaitEditor } from "../DraftWaitEditor";
import { readSavedWait } from "../DraftWaitEditor/utils";
import { FullRegenerationEditor } from "../FullRegenerationEditor";
import { readSavedRegeneration } from "../knob-save/utils";
import type { SettingSaver } from "../setting-save/types";
import type { InstanceGroup, PresentKey } from "../types";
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

export interface EditedRowProps {
  row: PresentKey;
  revision: string;
  saver: SettingSaver;
  refreshConfig: () => Promise<boolean>;
}

/** A key's editor, or its read-only row when this bundle cannot read the value the server sent. */
function EditedRow({ row, revision, saver, refreshConfig }: EditedRowProps) {
  const { configKey, entry } = row;
  const cap =
    configKey === InstanceConfigKeys.DAILY_CAP
      ? readSavedCap(entry)
      : undefined;
  if (cap !== undefined) {
    return (
      <DailyCapEditor
        leftover={entry.leftover}
        refreshConfig={refreshConfig}
        saved={{ value: cap.value, revision }}
        saver={saver}
      />
    );
  }
  const wait =
    configKey === InstanceConfigKeys.DRAFT_DEBOUNCE
      ? readSavedWait(entry)
      : undefined;
  if (wait !== undefined) {
    return (
      <DraftWaitEditor
        leftover={entry.leftover}
        refreshConfig={refreshConfig}
        saved={{ value: wait.value, revision }}
        saver={saver}
      />
    );
  }
  const regeneration =
    configKey === InstanceConfigKeys.FULL_REGENERATION
      ? readSavedRegeneration(entry)
      : undefined;
  if (regeneration !== undefined) {
    return (
      <FullRegenerationEditor
        leftover={entry.leftover}
        refreshConfig={refreshConfig}
        revision={revision}
        saved={regeneration}
        saver={saver}
      />
    );
  }
  return <ConfigRows rows={[row]} />;
}

/** A group's rows: the read-only ones, the ones an Operator edits, and the advanced ones behind a disclosure; only the keys the server sent. */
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
  const empty =
    lead === undefined &&
    rows.length === 0 &&
    edited.length === 0 &&
    advanced.length === 0;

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
          {t(group.headingKey)}
        </h2>
      )}
      {lead}
      {rows.length > 0 ? <ConfigRows rows={rows} /> : undefined}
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
    </section>
  );
}
