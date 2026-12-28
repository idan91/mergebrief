// Instance settings: one revision every save moves forward, a stale save
// refused per setting, and a list stored one row per entry.
import { describe, expect, it } from "vitest";
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
} from "../src/stores/instance-settings";
import {
  SettingChangeKinds,
  SettingSaveFailures,
  type InstanceSettingsReading,
  type InstanceSettingsStore,
  type SettingChange,
} from "../src/stores/instance-settings/types";
import { isReviewerId } from "../src/types";
import {
  brandWith,
  expectCheckViolation,
  registerSharedPglite,
} from "./helpers";

const shared = registerSharedPglite();

const OPERATOR = brandWith(isReviewerId, 777001n);
const DAILY_CAP = "daily-cap";
const DRAFT_DEBOUNCE = "draft-debounce";
const ALLOWED_USERS = "allowed-users";
const ALLOWED_ACCOUNTS = "allowed-accounts";

function setValue(key: string, value: number): SettingChange {
  return { kind: SettingChangeKinds.SET_VALUE, key, value };
}

function addUser(githubId: number): SettingChange {
  return {
    kind: SettingChangeKinds.ADD_ENTRY,
    listKey: ALLOWED_USERS,
    entryKey: String(githubId),
    value: { githubId },
  };
}

/** Saves against the instance's current revision and returns what the save produced. */
async function saveFresh(store: InstanceSettingsStore, change: SettingChange) {
  const readRevision = await store.readRevision();
  const saved = await store.save({ change, readRevision, savedBy: OPERATOR });
  if (!saved.ok) {
    throw new Error(`fixture save refused: ${saved.error}`);
  }
  return saved.value;
}

function makeReading(revision: bigint): InstanceSettingsReading {
  return { revision, settings: new Map(), entries: new Map() };
}

/** The same store, counting the full reads made through it. */
function stubCountedStore(store: InstanceSettingsStore) {
  const counter = { fullReads: 0 };
  const counted = {
    readRevision: () => store.readRevision(),
    read: () => {
      counter.fullReads += 1;
      return store.read();
    },
  };
  return { counted, counter };
}

describe("instance settings store", () => {
  it("reads revision 0 and no settings on an instance nobody has saved to", async () => {
    const store = createInstanceSettingsStore(shared.handle);

    const reading = await store.read();

    expect(reading.revision).toBe(0n);
    expect(reading.settings.size).toBe(0);
    expect(reading.entries.size).toBe(0);
  });

  it("checks a dependent setting at write time even on the first save", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await saveFresh(store, setValue(DAILY_CAP, 2));
    const result = await store.save({
      change: {
        kind: SettingChangeKinds.SET_VALUE,
        key: DRAFT_DEBOUNCE,
        value: 5,
        dependsOn: DAILY_CAP,
      },
      readRevision: 0n,
      savedBy: OPERATOR,
    });
    expect(result).toEqual({ ok: false, error: SettingSaveFailures.STALE });
    expect(await store.readRevision()).toBe(1n);
  });

  it("stores a value, reads it back and moves the revision by one", async () => {
    const store = createInstanceSettingsStore(shared.handle);

    const saved = await store.save({
      change: setValue(DAILY_CAP, 40),
      readRevision: 0n,
      savedBy: OPERATOR,
    });

    expect(saved).toEqual({ ok: true, value: { revision: 1n } });
    const reading = await store.read();
    expect(reading.revision).toBe(1n);
    expect(reading.settings.get(DAILY_CAP)).toBe(40);
  });

  it("stores a value the instance writes itself, with nobody saving", async () => {
    const store = createInstanceSettingsStore(shared.handle);

    const saved = await store.save({
      change: setValue(DAILY_CAP, 40),
      readRevision: 0n,
    });

    expect(saved.ok).toBe(true);
    expect((await store.read()).settings.get(DAILY_CAP)).toBe(40);
  });

  it("refuses a save that read the setting before its last change", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await saveFresh(store, setValue(DAILY_CAP, 40));

    const stale = await store.save({
      change: setValue(DAILY_CAP, 90),
      readRevision: 0n,
      savedBy: OPERATOR,
    });

    expect(stale).toEqual({ ok: false, error: SettingSaveFailures.STALE });
    const reading = await store.read();
    expect(reading.revision).toBe(1n);
    expect(reading.settings.get(DAILY_CAP)).toBe(40);
  });

  it("takes a save that read before another setting changed", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await saveFresh(store, setValue(DAILY_CAP, 40));

    const saved = await store.save({
      change: setValue(DRAFT_DEBOUNCE, 30),
      readRevision: 0n,
      savedBy: OPERATOR,
    });

    expect(saved).toEqual({ ok: true, value: { revision: 2n } });
    const reading = await store.read();
    expect(reading.settings.get(DAILY_CAP)).toBe(40);
    expect(reading.settings.get(DRAFT_DEBOUNCE)).toBe(30);
  });

  it("takes a save that read the setting's last change", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    const first = await saveFresh(store, setValue(DAILY_CAP, 40));

    const saved = await store.save({
      change: setValue(DAILY_CAP, 90),
      readRevision: first.revision,
      savedBy: OPERATOR,
    });

    expect(saved).toEqual({ ok: true, value: { revision: 2n } });
    expect((await store.read()).settings.get(DAILY_CAP)).toBe(90);
  });

  it("gives two saves sent together two revisions", async () => {
    const store = createInstanceSettingsStore(shared.handle);

    const saves = await Promise.all([
      store.save({ change: setValue(DAILY_CAP, 40), readRevision: 0n }),
      store.save({ change: setValue(DRAFT_DEBOUNCE, 30), readRevision: 0n }),
    ]);

    const revisions = saves.map((saved) => saved.ok && saved.value.revision);
    expect(new Set(revisions)).toEqual(new Set([1n, 2n]));
    expect((await store.read()).revision).toBe(2n);
  });

  it("refuses a key that is not a kebab-case token", async () => {
    const store = createInstanceSettingsStore(shared.handle);

    const save = store.save({
      change: setValue("spend.maxGenerationsPerDay", 40),
      readRevision: 0n,
    });

    await expectCheckViolation(save, "instance_setting_key_shape");
    expect((await store.read()).revision).toBe(0n);
  });
});

describe("instance settings store, lists", () => {
  it("adds an entry as its own row and names it in the result", async () => {
    const store = createInstanceSettingsStore(shared.handle);

    const saved = await saveFresh(store, addUser(4100));

    expect(saved.revision).toBe(1n);
    const reading = await store.read();
    expect(reading.entries.get(ALLOWED_USERS)).toEqual([
      { id: saved.entryId, entryKey: "4100", value: { githubId: 4100 } },
    ]);
    expect(reading.settings.has(ALLOWED_USERS)).toBe(false);
  });

  it("refuses an entry the list already holds and leaves the revision", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    const first = await saveFresh(store, addUser(4100));

    const again = await store.save({
      change: addUser(4100),
      readRevision: first.revision,
      savedBy: OPERATOR,
    });

    expect(again).toEqual({
      ok: false,
      error: SettingSaveFailures.ENTRY_EXISTS,
    });
    const reading = await store.read();
    expect(reading.revision).toBe(1n);
    expect(reading.entries.get(ALLOWED_USERS)).toHaveLength(1);
  });

  it("refuses an add that read the list before its last change", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await saveFresh(store, addUser(4100));

    const stale = await store.save({
      change: addUser(4200),
      readRevision: 0n,
      savedBy: OPERATOR,
    });

    expect(stale).toEqual({ ok: false, error: SettingSaveFailures.STALE });
    expect((await store.read()).entries.get(ALLOWED_USERS)).toHaveLength(1);
  });

  it("removes an entry and keeps the emptied list in the reading", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    const added = await saveFresh(store, addUser(4100));
    const entryId = added.entryId ?? 0n;

    const removed = await store.save({
      change: {
        kind: SettingChangeKinds.REMOVE_ENTRY,
        listKey: ALLOWED_USERS,
        entryId,
      },
      readRevision: added.revision,
      savedBy: OPERATOR,
    });

    expect(removed).toEqual({ ok: true, value: { revision: 2n, entryId } });
    expect((await store.read()).entries.get(ALLOWED_USERS)).toEqual([]);
  });

  it("refuses to remove an entry the list does not hold", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    const added = await saveFresh(store, addUser(4100));

    const removed = await store.save({
      change: {
        kind: SettingChangeKinds.REMOVE_ENTRY,
        listKey: ALLOWED_USERS,
        entryId: (added.entryId ?? 0n) + 1n,
      },
      readRevision: added.revision,
      savedBy: OPERATOR,
    });

    expect(removed).toEqual({
      ok: false,
      error: SettingSaveFailures.ENTRY_NOT_FOUND,
    });
    expect((await store.read()).revision).toBe(1n);
  });

  it("refuses a remove that read the list before its last change", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    const first = await saveFresh(store, addUser(4100));
    await saveFresh(store, addUser(4200));

    const stale = await store.save({
      change: {
        kind: SettingChangeKinds.REMOVE_ENTRY,
        listKey: ALLOWED_USERS,
        entryId: first.entryId ?? 0n,
      },
      readRevision: first.revision,
      savedBy: OPERATOR,
    });

    expect(stale).toEqual({ ok: false, error: SettingSaveFailures.STALE });
    expect((await store.read()).entries.get(ALLOWED_USERS)).toHaveLength(2);
  });
});

describe("instance settings store, several changes as one save", () => {
  it("applies every change at one revision", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    const added = await saveFresh(store, addUser(4100));

    const saved = await store.saveChanges({
      changes: [
        setValue(DAILY_CAP, 30),
        addUser(4200),
        {
          kind: SettingChangeKinds.REMOVE_ENTRY,
          listKey: ALLOWED_USERS,
          entryId: added.entryId ?? 0n,
        },
      ],
      readRevision: added.revision,
      savedBy: OPERATOR,
    });

    const reading = await store.read();
    const kept = reading.entries.get(ALLOWED_USERS) ?? [];
    expect(saved).toEqual({
      ok: true,
      value: { revision: 2n, addedEntryIds: kept.map((entry) => entry.id) },
    });
    expect(reading.revision).toBe(2n);
    expect(reading.settings.get(DAILY_CAP)).toBe(30);
    expect(kept.map((entry) => entry.entryKey)).toEqual(["4200"]);
  });

  it("writes nothing when one change is refused", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    const added = await saveFresh(store, addUser(4100));

    const saved = await store.saveChanges({
      changes: [setValue(DAILY_CAP, 30), addUser(4100)],
      readRevision: added.revision,
      savedBy: OPERATOR,
    });

    expect(saved).toEqual({
      ok: false,
      error: SettingSaveFailures.ENTRY_EXISTS,
    });
    const reading = await store.read();
    expect(reading.revision).toBe(1n);
    expect(reading.settings.has(DAILY_CAP)).toBe(false);
  });

  it("refuses the whole save when a setting it touches moved since the read", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await saveFresh(store, addUser(4100));

    const stale = await store.saveChanges({
      changes: [setValue(DAILY_CAP, 30), addUser(4200)],
      readRevision: 0n,
      savedBy: OPERATOR,
    });

    expect(stale).toEqual({ ok: false, error: SettingSaveFailures.STALE });
    const reading = await store.read();
    expect(reading.settings.has(DAILY_CAP)).toBe(false);
    expect(reading.entries.get(ALLOWED_USERS)).toHaveLength(1);
  });

  it("checks every setting before writing, so its own change is no conflict", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    const first = await saveFresh(store, addUser(4100));

    const saved = await store.saveChanges({
      changes: [addUser(4200), addUser(4300)],
      readRevision: first.revision,
      savedBy: OPERATOR,
    });

    const listed = (await store.read()).entries.get(ALLOWED_USERS) ?? [];
    expect(listed).toHaveLength(3);
    expect(saved).toEqual({
      ok: true,
      value: {
        revision: 2n,
        addedEntryIds: listed.slice(1).map((entry) => entry.id),
      },
    });
  });

  it("answers the current revision and moves nothing for no change", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    const first = await saveFresh(store, setValue(DAILY_CAP, 30));

    const saved = await store.saveChanges({
      changes: [],
      readRevision: first.revision,
      savedBy: OPERATOR,
    });

    expect(saved).toEqual({
      ok: true,
      value: { revision: 1n, addedEntryIds: [] },
    });
    expect(await store.readRevision()).toBe(1n);
  });

  it("refuses a value for a key that holds a list, writing nothing", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    const added = await saveFresh(store, addUser(4100));

    await expect(
      store.saveChanges({
        changes: [setValue(DAILY_CAP, 30), setValue(ALLOWED_USERS, 1)],
        readRevision: added.revision,
        savedBy: OPERATOR,
      }),
    ).rejects.toThrow("holds a list");
    expect((await store.read()).settings.has(DAILY_CAP)).toBe(false);
  });
});

describe("instance settings store, first-boot copy", () => {
  it("copies a list onto an instance that never held its key", async () => {
    const store = createInstanceSettingsStore(shared.handle);

    const copied = await store.seedLists([
      {
        listKey: ALLOWED_USERS,
        entries: [
          { entryKey: "4100", value: { githubId: 4100 } },
          { entryKey: "4200", value: { githubId: 4200 } },
        ],
      },
    ]);

    expect(copied).toEqual([ALLOWED_USERS]);
    const reading = await store.read();
    expect(reading.revision).toBe(1n);
    expect(
      reading.entries.get(ALLOWED_USERS)?.map((entry) => entry.entryKey),
    ).toEqual(["4100", "4200"]);
  });

  it("copies several lists at one revision", async () => {
    const store = createInstanceSettingsStore(shared.handle);

    const copied = await store.seedLists([
      { listKey: ALLOWED_USERS, entries: [] },
      {
        listKey: ALLOWED_ACCOUNTS,
        entries: [{ entryKey: "9919", value: { githubId: 9919 } }],
      },
    ]);

    expect(copied).toEqual([ALLOWED_USERS, ALLOWED_ACCOUNTS]);
    const reading = await store.read();
    expect(reading.revision).toBe(1n);
    expect(reading.entries.get(ALLOWED_USERS)).toEqual([]);
    expect(reading.entries.get(ALLOWED_ACCOUNTS)).toHaveLength(1);
  });

  it("leaves a list an Operator emptied, and the revision", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    const added = await saveFresh(store, addUser(4100));
    await saveFresh(store, {
      kind: SettingChangeKinds.REMOVE_ENTRY,
      listKey: ALLOWED_USERS,
      entryId: added.entryId ?? 0n,
    });

    const copied = await store.seedLists([
      {
        listKey: ALLOWED_USERS,
        entries: [{ entryKey: "4100", value: { githubId: 4100 } }],
      },
    ]);

    expect(copied).toEqual([]);
    const reading = await store.read();
    expect(reading.revision).toBe(2n);
    expect(reading.entries.get(ALLOWED_USERS)).toEqual([]);
  });
});

describe("instance settings store, first-boot copy of a value", () => {
  it("copies each value with no row at one revision, by nobody", async () => {
    const store = createInstanceSettingsStore(shared.handle);

    const copied = await store.seedValues([
      { key: DAILY_CAP, value: 40 },
      { key: DRAFT_DEBOUNCE, value: null },
    ]);

    expect(copied).toEqual([DAILY_CAP, DRAFT_DEBOUNCE]);
    const reading = await store.read();
    expect(reading.revision).toBe(1n);
    expect(reading.settings.get(DAILY_CAP)).toBe(40);
    expect(reading.settings.get(DRAFT_DEBOUNCE)).toBeNull();
    const savers = await shared.client.query(
      "select updated_by from instance_setting order by key",
    );
    expect(savers.rows).toEqual([{ updated_by: null }, { updated_by: null }]);
  });

  it("leaves a value an Operator saved, and the revision", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await saveFresh(store, setValue(DAILY_CAP, 40));

    const copied = await store.seedValues([{ key: DAILY_CAP, value: 300 }]);

    expect(copied).toEqual([]);
    const reading = await store.read();
    expect(reading.revision).toBe(1n);
    expect(reading.settings.get(DAILY_CAP)).toBe(40);
  });

  it("copies only the values whose keys are still free", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await saveFresh(store, setValue(DAILY_CAP, 40));

    const copied = await store.seedValues([
      { key: DAILY_CAP, value: 300 },
      { key: DRAFT_DEBOUNCE, value: 120 },
    ]);

    expect(copied).toEqual([DRAFT_DEBOUNCE]);
    const reading = await store.read();
    expect(reading.revision).toBe(2n);
    expect(reading.settings.get(DAILY_CAP)).toBe(40);
    expect(reading.settings.get(DRAFT_DEBOUNCE)).toBe(120);
  });

  it("leaves a key that already holds a list alone", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await saveFresh(store, addUser(4100));

    const seed = store.seedValues([{ key: ALLOWED_USERS, value: 40 }]);

    await expect(seed).resolves.toEqual([]);
    expect((await store.read()).entries.get(ALLOWED_USERS)).toHaveLength(1);
  });
});

describe("instance settings store, a key holds one kind", () => {
  it("refuses a value for a key that holds a list and keeps its entries", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await saveFresh(store, addUser(4100));

    const save = store.save({
      change: setValue(ALLOWED_USERS, 40),
      readRevision: 1n,
    });

    await expect(save).rejects.toThrow("allowed-users holds a list");
    const reading = await store.read();
    expect(reading.revision).toBe(1n);
    expect(reading.entries.get(ALLOWED_USERS)).toHaveLength(1);
  });

  it("refuses an entry for a key that holds a value", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await saveFresh(store, setValue(DAILY_CAP, 40));

    const save = store.save({
      change: {
        kind: SettingChangeKinds.ADD_ENTRY,
        listKey: DAILY_CAP,
        entryKey: "4100",
        value: { githubId: 4100 },
      },
      readRevision: 1n,
    });

    await expect(save).rejects.toThrow("daily-cap holds a value");
    const reading = await store.read();
    expect(reading.revision).toBe(1n);
    expect(reading.settings.get(DAILY_CAP)).toBe(40);
    expect(reading.entries.has(DAILY_CAP)).toBe(false);
  });
});

describe("instance settings reader", () => {
  it("hands back its last reading while the revision stands", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await saveFresh(store, setValue(DAILY_CAP, 40));
    const reader = createInstanceSettingsReader(store);

    const first = await reader.read();
    const second = await reader.read();

    expect(second).toBe(first);
    expect(first.settings.get(DAILY_CAP)).toBe(40);
  });

  it("reads again once a save moved the revision", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    const reader = createInstanceSettingsReader(store);
    const before = await reader.read();

    await saveFresh(store, setValue(DAILY_CAP, 40));
    const after = await reader.read();

    expect(before.revision).toBe(0n);
    expect(after.revision).toBe(1n);
    expect(after.settings.get(DAILY_CAP)).toBe(40);
  });

  it("sees a save made through another store on the same database", async () => {
    const reader = createInstanceSettingsReader(
      createInstanceSettingsStore(shared.handle),
    );
    await reader.read();

    await saveFresh(createInstanceSettingsStore(shared.handle), addUser(4100));

    expect((await reader.read()).entries.get(ALLOWED_USERS)).toHaveLength(1);
  });

  it("shares one full read between callers that arrive together", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    await saveFresh(store, setValue(DAILY_CAP, 40));
    const { counted, counter } = stubCountedStore(store);
    const reader = createInstanceSettingsReader(counted);

    const readings = await Promise.all([
      reader.read(),
      reader.read(),
      reader.read(),
    ]);

    expect(counter.fullReads).toBe(1);
    expect(readings[1]).toBe(readings[0]);
    expect(readings[2]).toBe(readings[0]);
  });

  it("never hands a caller a reading older than the revision it saw", async () => {
    const firstFullRead = Promise.withResolvers<InstanceSettingsReading>();
    const revisions = [1n, 2n];
    const fullReads = [firstFullRead.promise, Promise.resolve(makeReading(2n))];
    const reader = createInstanceSettingsReader({
      readRevision: async () => revisions.shift() ?? 2n,
      read: async () => fullReads.shift() ?? makeReading(2n),
    });

    const early = reader.read();
    const late = reader.read();
    firstFullRead.resolve(makeReading(1n));

    expect((await early).revision).toBe(1n);
    expect((await late).revision).toBe(2n);
  });
});
