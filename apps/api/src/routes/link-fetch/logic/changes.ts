// The changes one save of the link fetching form makes: the mode and the
// budget written every time, so a save that read the form before another
// Operator's change is refused as stale, and each host added or removed as
// its own row.
import {
  SettingChangeKinds,
  type SettingChange,
  type StoredSettingEntry,
} from "persistence";
import { InstanceConfigKeys } from "types/instance-config";
import type { LinkFetchPolicy } from "types/link-fetch";

/** No host the list does not hold and none twice, in the order sent. */
export function dedupeHosts(hosts: readonly string[]): readonly string[] {
  return [...new Set(hosts)];
}

export function listLinkFetchChanges(
  storedHosts: readonly StoredSettingEntry[],
  next: LinkFetchPolicy,
): readonly SettingChange[] {
  const listKey = InstanceConfigKeys.LINK_FETCH_HOSTS;
  const kept = new Set(next.hosts);
  const held = new Set(storedHosts.map((entry) => entry.entryKey));
  const removals: SettingChange[] = storedHosts
    .filter((entry) => !kept.has(entry.entryKey))
    .map((entry) => ({
      kind: SettingChangeKinds.REMOVE_ENTRY,
      listKey,
      entryId: entry.id,
    }));
  const additions: SettingChange[] = next.hosts
    .filter((host) => !held.has(host))
    .map((host) => ({
      kind: SettingChangeKinds.ADD_ENTRY,
      listKey,
      entryKey: host,
      value: null,
    }));
  return [
    {
      kind: SettingChangeKinds.SET_VALUE,
      key: InstanceConfigKeys.LINK_FETCH_MODE,
      value: next.mode,
    },
    {
      kind: SettingChangeKinds.SET_VALUE,
      key: InstanceConfigKeys.LINK_FETCH_MAX_CHARS,
      value: next.maxTotalChars,
    },
    ...removals,
    ...additions,
  ];
}
