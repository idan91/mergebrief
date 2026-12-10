import type { AllowedListsView } from "contract";
import type { InstanceSettingsStore } from "persistence";
import { LIST_KEY_BY_KIND } from "./consts";
import { toEntryView } from "./logic/entry-views";
import { AllowedListKinds } from "./types";

/** Both lists as stored now, with the revision a save sends back. */
export async function readAllowedLists(
  store: Pick<InstanceSettingsStore, "read">,
): Promise<AllowedListsView> {
  const reading = await store.read();
  const users = reading.entries.get(LIST_KEY_BY_KIND[AllowedListKinds.USERS]);
  const accounts = reading.entries.get(
    LIST_KEY_BY_KIND[AllowedListKinds.ACCOUNTS],
  );
  return {
    revision: String(reading.revision),
    users: (users ?? []).map(toEntryView),
    accounts: (accounts ?? []).map(toEntryView),
  };
}
