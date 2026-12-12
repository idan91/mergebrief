// The instance's trackers as Instance settings: one entry of one list per
// tracker, judged by the file's own schema and list rules. An entry's key is
// what may appear once on a list (one GitHub, one Jira, one Notion board per
// prefix), so the store refuses a second of each. A stored entry that does
// not parse, or that breaks a rule across entries, is skipped: a reading
// never holds more trackers than the saves let in.
import { z } from "zod/v4";
import {
  InstanceConfigKeys,
  type InstanceConfigKey,
} from "types/instance-config";
import { TicketTrackers, TrackerEntryRules } from "types/trackers";
import type { Result } from "types/utils";
import {
  TrackerConfigSchema,
  refineTrackerSettings,
  type TrackerConfig,
} from "./trackers";

const TRACKERS_KEY = InstanceConfigKeys.TRACKERS;
const { MAX_TRACKERS } = TrackerEntryRules;
const NOTION_KEY_SEPARATOR = ":";
/** Where a list rule's issue names the entry it refuses: `trackers.<index>...`. */
const ISSUE_INDEX_POSITION = 1;

/** The list as the file judges it, without the file's own minimum: an Operator may remove every entry. */
const storedTrackerListSchema = z
  .array(TrackerConfigSchema)
  .max(MAX_TRACKERS)
  .superRefine((trackers, context) => {
    refineTrackerSettings({ trackers }, context);
  });

/** One list entry as the store holds it. */
export interface StoredTrackerEntry {
  readonly id: bigint;
  readonly entryKey: string;
  readonly value: unknown;
}

/** A tracker the store holds, with the entry id a change or removal names. */
export interface StoredTracker {
  readonly id: bigint;
  readonly tracker: TrackerConfig;
}

export interface StoredTrackers {
  /** In stored order. */
  readonly entries: readonly StoredTracker[];
  /** The entries skipped, for the reader to log by id; never a value. */
  readonly unreadableEntryIds: readonly bigint[];
}

/** A tracker as a stored value: the fields it sets and none it leaves out. */
export type StoredTrackerValue = Readonly<
  Record<string, string | readonly string[]>
>;

/** What the first boot copies: the file's entries, none included, `siblingRepos` left in the file. */
export interface TrackerSeed {
  readonly listKey: InstanceConfigKey;
  readonly entries: readonly {
    readonly entryKey: string;
    readonly value: StoredTrackerValue;
  }[];
}

/** The entry's key on the list: its kind, and a Notion board's prefix in capitals. */
export function toTrackerEntryKey(tracker: TrackerConfig): string {
  if (tracker.kind !== TicketTrackers.NOTION) {
    return tracker.kind;
  }
  const prefix = tracker.keyPrefix.toUpperCase();
  return `${tracker.kind}${NOTION_KEY_SEPARATOR}${prefix}`;
}

export function toStoredTrackerValue(
  tracker: TrackerConfig,
): StoredTrackerValue {
  const value: Record<string, string | readonly string[]> = {};
  for (const [field, fieldValue] of Object.entries(tracker)) {
    if (fieldValue !== undefined) {
      value[field] = fieldValue;
    }
  }
  return value;
}

function listIssuePaths(error: z.ZodError): readonly string[] {
  return error.issues.map((issue) => issue.path.map(String).join("."));
}

/** One entry by the file's schema; a refusal names fields, never a value. */
export function checkTrackerEntry(
  raw: unknown,
): Result<TrackerConfig, readonly string[]> {
  const parsed = TrackerConfigSchema.safeParse(raw);
  if (parsed.success) {
    return { ok: true, value: parsed.data };
  }
  return { ok: false, error: listIssuePaths(parsed.error) };
}

/** A whole list by the file's rules across entries; a refusal names positions, never a value. */
export function checkTrackerList(
  trackers: readonly TrackerConfig[],
): Result<readonly TrackerConfig[], readonly string[]> {
  const parsed = storedTrackerListSchema.safeParse(trackers);
  if (parsed.success) {
    return { ok: true, value: parsed.data };
  }
  return { ok: false, error: listIssuePaths(parsed.error) };
}

export function listTrackerSeeds(
  trackers: readonly TrackerConfig[],
): TrackerSeed {
  return {
    listKey: TRACKERS_KEY,
    entries: trackers.map((tracker) => ({
      entryKey: toTrackerEntryKey(tracker),
      value: toStoredTrackerValue(tracker),
    })),
  };
}

/** Each entry its own schema passes, stored under the key it should be. */
function parseEntries(entries: readonly StoredTrackerEntry[]): {
  readonly parsed: StoredTracker[];
  readonly unreadable: bigint[];
} {
  const parsed: StoredTracker[] = [];
  const unreadable: bigint[] = [];
  for (const entry of entries) {
    const checked = TrackerConfigSchema.safeParse(entry.value);
    const keyed =
      checked.success && toTrackerEntryKey(checked.data) === entry.entryKey;
    if (checked.success && keyed) {
      parsed.push({ id: entry.id, tracker: checked.data });
    } else {
      unreadable.push(entry.id);
    }
  }
  return { parsed, unreadable };
}

/** The positions a list rule refuses: always the later of two entries. */
function findRefusedPositions(entries: readonly StoredTracker[]): Set<number> {
  const trackers = entries.map((entry) => entry.tracker);
  const parsed = storedTrackerListSchema.safeParse(trackers);
  const refused = new Set<number>();
  if (parsed.success) {
    return refused;
  }
  for (const issue of parsed.error.issues) {
    const position = issue.path[ISSUE_INDEX_POSITION];
    if (typeof position === "number") {
      refused.add(position);
    }
  }
  return refused;
}

/** The stored trackers; none where no list is stored. */
export function readStoredTrackers(
  entries: ReadonlyMap<string, readonly StoredTrackerEntry[]>,
): StoredTrackers {
  const { parsed, unreadable } = parseEntries(entries.get(TRACKERS_KEY) ?? []);
  const held = parsed.slice(0, MAX_TRACKERS);
  const overflow = parsed.slice(MAX_TRACKERS).map((entry) => entry.id);

  const refused = findRefusedPositions(held);
  const kept = held.filter((_, position) => !refused.has(position));
  const broken = held.filter((_, position) => refused.has(position));
  const skipped = [...unreadable, ...broken.map((entry) => entry.id)];
  return {
    entries: kept,
    unreadableEntryIds: [...skipped, ...overflow].toSorted((left, right) =>
      left < right ? -1 : 1,
    ),
  };
}

/** The file's `siblingRepos` holds only while a GitHub entry is stored: removing it narrows issue reach. */
export function resolveSiblingRepos(
  fileSiblingRepos: boolean,
  trackers: readonly TrackerConfig[],
): boolean {
  const hasGitHub = trackers.some(
    (tracker) => tracker.kind === TicketTrackers.GITHUB,
  );
  return fileSiblingRepos && hasGitHub;
}
