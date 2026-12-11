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
import { RetentionEditor } from "../RetentionEditor";
import {
  AUDIT_RETENTION_SPEC,
  PULL_REQUEST_RETENTION_SPEC,
} from "../RetentionEditor/consts";
import type { RetentionSpec } from "../RetentionEditor/types";
import { readSavedRetention } from "../RetentionEditor/utils";
import type { SettingSaver } from "../setting-save/types";
import { SettingRows } from "../SettingRows";
import type { InstanceGroup, PresentKey } from "../types";
import { UpdateCheckEditor } from "../UpdateCheckEditor";
import { readSavedUpdateCheck } from "../UpdateCheckEditor/utils";
import { listPresentKeys } from "../utils";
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

/** The retention window each key holds, by the row that edits it. */
const RETENTION_SPECS: ReadonlyMap<InstanceConfigKey, RetentionSpec> = new Map(
  [PULL_REQUEST_RETENTION_SPEC, AUDIT_RETENTION_SPEC].map((spec) => [
    spec.configKey,
    spec,
  ]),
);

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
  const retentionSpec = RETENTION_SPECS.get(configKey);
  const retention =
    retentionSpec === undefined ? undefined : readSavedRetention(entry);
  if (retentionSpec !== undefined && retention !== undefined) {
    return (
      <RetentionEditor
        leftover={entry.leftover}
        refreshConfig={refreshConfig}
        saved={{ value: retention.value, revision }}
        saver={saver}
        spec={retentionSpec}
      />
    );
  }
  const updateCheck =
    configKey === InstanceConfigKeys.UPDATE_CHECK
      ? readSavedUpdateCheck(entry)
      : undefined;
  if (updateCheck !== undefined) {
    return (
      <UpdateCheckEditor
        leftover={entry.leftover}
        refreshConfig={refreshConfig}
        saved={{ value: updateCheck.value, revision }}
        saver={saver}
      />
    );
  }
  return <ConfigRows rows={[row]} />;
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
          {t(group.headingKey)}
        </h2>
      )}
      {lead}
      {rows.length > 0 ? <ConfigRows rows={rows} /> : undefined}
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
