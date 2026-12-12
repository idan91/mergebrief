// How the two `allowed` lists sit in the Instance settings: one entry per
// GitHub id, keyed by the id in decimal. The entry's own value says nothing
// more.
import { ALLOWED_ID_PATTERN } from "contract";
import type { ListSeed, StoredSettingEntry } from "persistence";

export function toAllowedEntryKey(githubId: bigint): string {
  return String(githubId);
}

/** The list as first boot copies it, in ascending id order so two boots write the same rows. */
export function toAllowedSeed(
  listKey: string,
  githubIds: ReadonlySet<bigint>,
): ListSeed {
  const sorted = [...githubIds].toSorted((left, right) =>
    left < right ? -1 : 1,
  );
  return {
    listKey,
    entries: sorted.map((githubId) => ({
      entryKey: toAllowedEntryKey(githubId),
      value: null,
    })),
  };
}

/** The ids a stored list names. An entry whose key is no id names nobody. */
export function parseAllowedIds(
  entries: readonly StoredSettingEntry[] | undefined,
): ReadonlySet<bigint> {
  const ids = new Set<bigint>();
  for (const entry of entries ?? []) {
    if (ALLOWED_ID_PATTERN.test(entry.entryKey)) {
      ids.add(BigInt(entry.entryKey));
    }
  }
  return ids;
}
