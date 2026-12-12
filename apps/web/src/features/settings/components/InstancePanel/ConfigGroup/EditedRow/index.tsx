import { InstanceConfigKeys, type InstanceConfigKey } from "types";

import { DailyCapEditor } from "../../DailyCapEditor";
import { readSavedCap } from "../../DailyCapEditor/utils";
import { DraftWaitEditor } from "../../DraftWaitEditor";
import { readSavedWait } from "../../DraftWaitEditor/utils";
import { FullRegenerationEditor } from "../../FullRegenerationEditor";
import { readSavedRegeneration } from "../../knob-save/utils";
import { RetentionEditor } from "../../RetentionEditor";
import {
  AUDIT_RETENTION_SPEC,
  PULL_REQUEST_RETENTION_SPEC,
} from "../../RetentionEditor/consts";
import type { RetentionSpec } from "../../RetentionEditor/types";
import { readSavedRetention } from "../../RetentionEditor/utils";
import type { SettingSaver } from "../../setting-save/types";
import type { PresentKey } from "../../types";
import { UpdateCheckEditor } from "../../UpdateCheckEditor";
import { readSavedUpdateCheck } from "../../UpdateCheckEditor/utils";
import { ConfigRows } from "../ConfigRows";

/** The retention window each key holds, by the row that edits it. */
const RETENTION_SPECS: ReadonlyMap<InstanceConfigKey, RetentionSpec> = new Map(
  [PULL_REQUEST_RETENTION_SPEC, AUDIT_RETENTION_SPEC].map((spec) => [
    spec.configKey,
    spec,
  ]),
);

export interface EditedRowProps {
  row: PresentKey;
  revision: string;
  saver: SettingSaver;
  refreshConfig: () => Promise<boolean>;
}

/** A key's editor, or its read-only row when this bundle cannot read the value the server sent. */
export function EditedRow({
  row,
  revision,
  saver,
  refreshConfig,
}: EditedRowProps) {
  const { configKey, entry } = row;
  const cap =
    configKey === InstanceConfigKeys.DAILY_CAP
      ? readSavedCap(entry)
      : undefined;
  if (cap !== undefined) {
    return (
      <DailyCapEditor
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
        refreshConfig={refreshConfig}
        saved={{ value: updateCheck.value, revision }}
        saver={saver}
      />
    );
  }
  return <ConfigRows rows={[row]} />;
}
