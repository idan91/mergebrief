// Sets an Instance setting as an Operator's save would, so a test states the
// value it runs under and every reader meets it in the database.
import { InstanceConfigKeys } from "types/instance-config";
import type { DailyCap } from "types/instance-settings";
import type { AppDatabase } from "../db/handle";
import { createInstanceSettingsStore } from "../stores/instance-settings";
import {
  SettingChangeKinds,
  type SettingValue,
} from "../stores/instance-settings/types";

/** Saves `value` under `key` over whatever the instance holds, parseable or not. */
export async function setTestSettingValue(
  handle: AppDatabase,
  key: string,
  value: SettingValue,
): Promise<void> {
  const store = createInstanceSettingsStore(handle);
  const { revision } = await store.read();
  const saved = await store.save({
    change: { kind: SettingChangeKinds.SET_VALUE, key, value },
    readRevision: revision,
  });
  if (!saved.ok) {
    throw new Error(`test setting save refused: ${saved.error}`);
  }
}

/** Saves `cap` over whatever the instance holds. */
export async function setTestDailyCap(
  handle: AppDatabase,
  cap: DailyCap,
): Promise<void> {
  await setTestSettingValue(handle, InstanceConfigKeys.DAILY_CAP, cap);
}

/** Saves the draft wait in seconds over whatever the instance holds; null is off. */
export async function setTestDraftDebounce(
  handle: AppDatabase,
  seconds: number | null,
): Promise<void> {
  await setTestSettingValue(handle, InstanceConfigKeys.DRAFT_DEBOUNCE, seconds);
}
