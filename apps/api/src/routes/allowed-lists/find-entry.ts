import type { InstanceSettingsStore, StoredSettingEntry } from "persistence";
import { LIST_KEY_BY_KIND } from "./consts";
import type { AllowedListKind } from "./types";

/** The entry a removal names, read now so the audit row can say whose id it held. */
export async function findAllowedEntry(
  store: Pick<InstanceSettingsStore, "read">,
  kind: AllowedListKind,
  entryId: bigint,
): Promise<StoredSettingEntry | undefined> {
  const reading = await store.read();
  const entries = reading.entries.get(LIST_KEY_BY_KIND[kind]) ?? [];
  return entries.find((entry) => entry.id === entryId);
}
