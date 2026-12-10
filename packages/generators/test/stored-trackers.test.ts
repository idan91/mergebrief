import { InstanceConfigKeys } from "types/instance-config";
import { TicketTrackers, TrackerEntryRules } from "types/trackers";
import { describe, expect, it } from "vitest";

import {
  checkTrackerEntry,
  checkTrackerList,
  listTrackerSeeds,
  readStoredTrackers,
  resolveSiblingRepos,
  toTrackerEntryKey,
  type StoredTrackerEntry,
} from "../src/config/stored-trackers";
import type { TrackerConfig } from "../src/config/trackers";

const KEY = InstanceConfigKeys.TRACKERS;
const DATABASE_ID = "a".repeat(32);
const NOTION: TrackerConfig = {
  kind: TicketTrackers.NOTION,
  keyPrefix: "ACME",
  databaseId: DATABASE_ID,
};
const JIRA: TrackerConfig = {
  kind: TicketTrackers.JIRA,
  projectKeys: ["OPS", "WEB"],
};
const GITHUB: TrackerConfig = {
  kind: TicketTrackers.GITHUB,
  issuesRepo: "acme/tracker",
};

function makeEntry(id: number, value: unknown): StoredTrackerEntry {
  const parsed = checkTrackerEntry(value);
  const entryKey = parsed.ok ? toTrackerEntryKey(parsed.value) : "broken";
  return { id: BigInt(id), entryKey, value };
}

function makeEntries(
  entries: readonly StoredTrackerEntry[],
): ReadonlyMap<string, readonly StoredTrackerEntry[]> {
  return new Map([[KEY, entries]]);
}

describe("toTrackerEntryKey", () => {
  it("keys GitHub and Jira by kind, a Notion board by its prefix in capitals", () => {
    expect(toTrackerEntryKey(GITHUB)).toBe("github");
    expect(toTrackerEntryKey(JIRA)).toBe("jira");
    expect(toTrackerEntryKey({ ...NOTION, keyPrefix: "acme" })).toBe(
      "notion:ACME",
    );
  });
});

describe("checkTrackerEntry", () => {
  it("passes an entry the file passes, in the file's form", () => {
    const dashed = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

    const checked = checkTrackerEntry({ ...NOTION, databaseId: dashed });

    expect(checked).toEqual({ ok: true, value: NOTION });
  });

  it("refuses an entry the file refuses, naming fields and never a value", () => {
    const checked = checkTrackerEntry({
      kind: TicketTrackers.NOTION,
      keyPrefix: "not a prefix",
      databaseId: "secret-board",
    });

    expect(checked.ok).toBe(false);
    const issues = checked.ok ? [] : checked.error;
    expect(issues).toEqual(["keyPrefix", "databaseId"]);
  });

  it("refuses siblingRepos, which stays in the file", () => {
    const checked = checkTrackerEntry({ ...GITHUB, siblingRepos: true });

    expect(checked.ok).toBe(false);
  });
});

describe("checkTrackerList", () => {
  it("passes a list the file passes", () => {
    expect(checkTrackerList([NOTION, JIRA, GITHUB])).toEqual({
      ok: true,
      value: [NOTION, JIRA, GITHUB],
    });
  });

  it("refuses a second GitHub entry and a prefix on two trackers", () => {
    const clash: TrackerConfig = {
      kind: TicketTrackers.JIRA,
      projectKeys: ["acme"],
    };

    const checked = checkTrackerList([NOTION, GITHUB, clash, GITHUB]);

    expect(checked).toEqual({
      ok: false,
      error: ["trackers.3", "trackers.2.projectKeys.0"],
    });
  });

  it("refuses more entries than the file holds", () => {
    const boards = Array.from(
      { length: TrackerEntryRules.MAX_TRACKERS + 1 },
      (_, index) => ({
        ...NOTION,
        keyPrefix: `B${index}`,
      }),
    );

    expect(checkTrackerList(boards).ok).toBe(false);
  });
});

describe("listTrackerSeeds", () => {
  it("copies each entry under its key, with no field the entry leaves out", () => {
    const seed = listTrackerSeeds([NOTION, { kind: TicketTrackers.GITHUB }]);

    expect(seed).toEqual({
      listKey: KEY,
      entries: [
        { entryKey: "notion:ACME", value: NOTION },
        { entryKey: "github", value: { kind: TicketTrackers.GITHUB } },
      ],
    });
  });
});

describe("readStoredTrackers", () => {
  it("reads none where no list is stored", () => {
    expect(readStoredTrackers(new Map())).toEqual({
      entries: [],
      unreadableEntryIds: [],
    });
  });

  it("reads each stored entry with its id", () => {
    const reading = makeEntries([makeEntry(4, NOTION), makeEntry(7, GITHUB)]);

    expect(readStoredTrackers(reading)).toEqual({
      entries: [
        { id: 4n, tracker: NOTION },
        { id: 7n, tracker: GITHUB },
      ],
      unreadableEntryIds: [],
    });
  });

  it("skips an entry that does not parse and keeps the others", () => {
    const reading = makeEntries([
      makeEntry(4, NOTION),
      makeEntry(5, { kind: TicketTrackers.NOTION, keyPrefix: "X" }),
      makeEntry(7, GITHUB),
    ]);

    const stored = readStoredTrackers(reading);

    expect(stored.entries.map((entry) => entry.id)).toEqual([4n, 7n]);
    expect(stored.unreadableEntryIds).toEqual([5n]);
  });

  it("skips an entry stored under another entry's key", () => {
    const reading = makeEntries([
      { id: 4n, entryKey: "github", value: NOTION },
    ]);

    expect(readStoredTrackers(reading)).toEqual({
      entries: [],
      unreadableEntryIds: [4n],
    });
  });

  it("skips the later of two entries that break a rule across entries", () => {
    const clash: TrackerConfig = {
      kind: TicketTrackers.JIRA,
      projectKeys: ["ACME"],
    };
    const reading = makeEntries([makeEntry(4, NOTION), makeEntry(5, clash)]);

    expect(readStoredTrackers(reading)).toEqual({
      entries: [{ id: 4n, tracker: NOTION }],
      unreadableEntryIds: [5n],
    });
  });

  it("reads no more entries than the file holds", () => {
    const boards = Array.from(
      { length: TrackerEntryRules.MAX_TRACKERS + 1 },
      (_, index) => makeEntry(index + 1, { ...NOTION, keyPrefix: `B${index}` }),
    );

    const stored = readStoredTrackers(makeEntries(boards));

    expect(stored.entries).toHaveLength(TrackerEntryRules.MAX_TRACKERS);
    expect(stored.unreadableEntryIds).toEqual([
      BigInt(TrackerEntryRules.MAX_TRACKERS + 1),
    ]);
  });
});

describe("resolveSiblingRepos", () => {
  it("holds the file's value while a GitHub entry is stored", () => {
    expect(resolveSiblingRepos(true, [NOTION, GITHUB])).toBe(true);
    expect(resolveSiblingRepos(false, [GITHUB])).toBe(false);
  });

  it("is off once the GitHub entry is removed", () => {
    expect(resolveSiblingRepos(true, [NOTION])).toBe(false);
  });
});
