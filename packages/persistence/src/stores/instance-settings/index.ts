// Instance settings, instance-wide and never behind a scope: the keys an
// Operator changes on the Instance tab. Saves are serialized on the one
// `instance_revision` row, which every save locks first and moves forward
// by one, so a reading's revision names exactly the saves it holds.
import { and, eq } from "drizzle-orm";
import type { Result } from "types/utils";
import { type AppDatabase, type AppDrizzle, internal } from "../../db/handle";
import { instanceRevision } from "../../schema/instance-revision";
import { instanceSetting } from "../../schema/instance-setting";
import { instanceSettingEntry } from "../../schema/instance-setting-entry";
import type { ReviewerId } from "../../types";
import { traceStore } from "../trace-store";
import { tryPassphraseUnderLock } from "./passphrase-lock";
import {
  SettingChangeKinds,
  SettingSaveFailures,
  type AddEntryChange,
  type InstanceSettingsReader,
  type InstanceSettingsReading,
  type InstanceSettingsStore,
  type ListSeed,
  type RemoveEntryChange,
  type SetValueChange,
  type SettingChange,
  type SettingSaveFailure,
  type SettingSaveResult,
  type SettingsSave,
  type SettingsSaveResult,
  type StoredSettingEntry,
  type ValueSeed,
} from "./types";

const FIRST_REVISION = 0n;

/** What one save writes with, inside its transaction. */
interface SaveStep {
  readonly tx: AppDrizzle;
  readonly revision: bigint;
  readonly savedBy: ReviewerId | undefined;
}

function resolveSettingKey(change: SettingChange): string {
  return change.kind === SettingChangeKinds.SET_VALUE
    ? change.key
    : change.listKey;
}

async function selectRevision(executor: AppDrizzle): Promise<bigint> {
  const rows = await executor
    .select({ revision: instanceRevision.revision })
    .from(instanceRevision);
  return rows[0]?.revision ?? FIRST_REVISION;
}

/** Takes the one row every save takes first, creating it on the first save. */
async function lockRevision(tx: AppDrizzle): Promise<bigint> {
  await tx
    .insert(instanceRevision)
    .values({ revision: FIRST_REVISION })
    .onConflictDoNothing();
  const rows = await tx
    .select({ revision: instanceRevision.revision })
    .from(instanceRevision)
    .for("update");
  const row = rows[0];
  if (row === undefined) {
    throw new Error("instance_revision holds no row after its insert");
  }
  return row.revision;
}

/** What a save needs to know of the row it is about to change. */
interface SettingRow {
  readonly changedAtRevision: bigint;
  /** NULL on a list's row: its entries hold the values. */
  readonly value: string | null;
}

async function findSettingRow(
  tx: AppDrizzle,
  key: string,
): Promise<SettingRow | undefined> {
  const rows = await tx
    .select({
      changedAtRevision: instanceSetting.changedAtRevision,
      value: instanceSetting.value,
    })
    .from(instanceSetting)
    .where(eq(instanceSetting.key, key));
  return rows[0];
}

/**
 * A key holds a value or a list for good. A change of the other kind is the
 * caller's bug, not a refusal: taken, it would hide the list's entries from
 * every reading.
 */
function assertKindHolds(change: SettingChange, row: SettingRow): void {
  const key = resolveSettingKey(change);
  const holdsList = row.value === null;
  const isValueChange = change.kind === SettingChangeKinds.SET_VALUE;
  if (holdsList && isValueChange) {
    throw new Error(`instance setting ${key} holds a list, not a value`);
  }
  if (!holdsList && !isValueChange) {
    throw new Error(`instance setting ${key} holds a value, not a list`);
  }
}

async function setValue(step: SaveStep, change: SetValueChange): Promise<void> {
  const written = {
    value: JSON.stringify(change.value),
    changedAtRevision: step.revision,
    updatedAt: new Date(),
    updatedBy: step.savedBy ?? null,
  };
  await step.tx
    .insert(instanceSetting)
    .values({ key: change.key, ...written })
    .onConflictDoUpdate({ target: instanceSetting.key, set: written });
}

/** Stamps the list's own row, which holds the revision the list last changed at. */
async function touchList(step: SaveStep, listKey: string): Promise<void> {
  const written = {
    changedAtRevision: step.revision,
    updatedAt: new Date(),
    updatedBy: step.savedBy ?? null,
  };
  await step.tx
    .insert(instanceSetting)
    .values({ key: listKey, ...written })
    .onConflictDoUpdate({ target: instanceSetting.key, set: written });
}

async function findEntryId(
  tx: AppDrizzle,
  change: AddEntryChange,
): Promise<bigint | undefined> {
  const sameEntry = and(
    eq(instanceSettingEntry.listKey, change.listKey),
    eq(instanceSettingEntry.entryKey, change.entryKey),
  );
  const rows = await tx
    .select({ id: instanceSettingEntry.id })
    .from(instanceSettingEntry)
    .where(sameEntry);
  return rows[0]?.id;
}

async function addEntry(
  step: SaveStep,
  change: AddEntryChange,
): Promise<bigint | undefined> {
  const existing = await findEntryId(step.tx, change);
  if (existing !== undefined) {
    return undefined;
  }
  await touchList(step, change.listKey);
  const rows = await step.tx
    .insert(instanceSettingEntry)
    .values({
      listKey: change.listKey,
      entryKey: change.entryKey,
      value: JSON.stringify(change.value),
      createdBy: step.savedBy ?? null,
    })
    .returning({ id: instanceSettingEntry.id });
  const row = rows[0];
  if (row === undefined) {
    throw new Error("instance_setting_entry insert returned no row");
  }
  return row.id;
}

async function removeEntry(
  step: SaveStep,
  change: RemoveEntryChange,
): Promise<bigint | undefined> {
  const sameEntry = and(
    eq(instanceSettingEntry.listKey, change.listKey),
    eq(instanceSettingEntry.id, change.entryId),
  );
  const rows = await step.tx
    .delete(instanceSettingEntry)
    .where(sameEntry)
    .returning({ id: instanceSettingEntry.id });
  const removed = rows[0];
  if (removed === undefined) {
    return undefined;
  }
  await touchList(step, change.listKey);
  return removed.id;
}

async function moveRevision(step: SaveStep): Promise<void> {
  await step.tx.update(instanceRevision).set({ revision: step.revision });
}

/** Writes the change at the step's revision, without moving it; a refused entry change writes nothing. */
async function writeChange(
  step: SaveStep,
  change: SettingChange,
): Promise<Result<bigint | undefined, SettingSaveFailure>> {
  if (change.kind === SettingChangeKinds.SET_VALUE) {
    await setValue(step, change);
    return { ok: true, value: undefined };
  }

  const isAdd = change.kind === SettingChangeKinds.ADD_ENTRY;
  const entryId = isAdd
    ? await addEntry(step, change)
    : await removeEntry(step, change);
  if (entryId === undefined) {
    const error = isAdd
      ? SettingSaveFailures.ENTRY_EXISTS
      : SettingSaveFailures.ENTRY_NOT_FOUND;
    return { ok: false, error };
  }
  return { ok: true, value: entryId };
}

/** Writes the change at the step's revision and moves to it; a refused entry change writes nothing. */
async function applyChange(
  step: SaveStep,
  change: SettingChange,
): Promise<SettingSaveResult> {
  const written = await writeChange(step, change);
  if (!written.ok) {
    return written;
  }
  await moveRevision(step);
  const entryId = written.value;
  if (entryId === undefined) {
    return { ok: true, value: { revision: step.revision } };
  }
  return { ok: true, value: { revision: step.revision, entryId } };
}

/**
 * Whether the save may write its change: throws when the key holds the
 * other kind, refuses when the setting changed after `readRevision`.
 */
async function checkChange(
  tx: AppDrizzle,
  change: SettingChange,
  readRevision: bigint,
): Promise<boolean> {
  if (change.kind === SettingChangeKinds.SET_VALUE && change.dependsOn) {
    const dependency = await findSettingRow(tx, change.dependsOn);
    if (dependency && dependency.changedAtRevision > readRevision) {
      return false;
    }
  }
  const row = await findSettingRow(tx, resolveSettingKey(change));
  if (row === undefined) {
    return true;
  }
  assertKindHolds(change, row);
  return row.changedAtRevision <= readRevision;
}

/** Thrown inside a several-change save's transaction to roll back what it wrote. */
class RefusedChange extends Error {
  constructor(readonly failure: SettingSaveFailure) {
    super(`instance settings save refused: ${failure}`);
  }
}

/**
 * Every change of one save, checked before any is written so a change the
 * save itself made is no conflict, then written at one revision. A refused
 * entry change rolls back the whole save.
 */
async function applyChanges(
  tx: AppDrizzle,
  { changes, readRevision, savedBy }: SettingsSave,
): Promise<SettingsSaveResult> {
  const current = await lockRevision(tx);
  for (const change of changes) {
    // One check after another, inside the transaction's lock.
    if (!(await checkChange(tx, change, readRevision))) {
      return { ok: false, error: SettingSaveFailures.STALE };
    }
  }
  if (changes.length === 0) {
    return { ok: true, value: { revision: current, addedEntryIds: [] } };
  }
  const step: SaveStep = { tx, revision: current + 1n, savedBy };
  const addedEntryIds: bigint[] = [];
  for (const change of changes) {
    // In order: a later change reads the rows an earlier one wrote.
    const written = await writeChange(step, change);
    if (!written.ok) {
      throw new RefusedChange(written.error);
    }
    const isAdd = change.kind === SettingChangeKinds.ADD_ENTRY;
    if (isAdd && written.value !== undefined) {
      addedEntryIds.push(written.value);
    }
  }
  await moveRevision(step);
  return { ok: true, value: { revision: step.revision, addedEntryIds } };
}

/** Writes one list and its entries; answers whether its key was free. */
async function seedList(step: SaveStep, seed: ListSeed): Promise<boolean> {
  const row = await findSettingRow(step.tx, seed.listKey);
  if (row !== undefined) {
    return false;
  }
  await touchList(step, seed.listKey);
  if (seed.entries.length > 0) {
    await step.tx.insert(instanceSettingEntry).values(
      seed.entries.map((entry) => ({
        listKey: seed.listKey,
        entryKey: entry.entryKey,
        value: JSON.stringify(entry.value),
        createdBy: null,
      })),
    );
  }
  return true;
}

/** Writes one value; answers whether its key was free. */
async function seedValue(step: SaveStep, seed: ValueSeed): Promise<boolean> {
  const row = await findSettingRow(step.tx, seed.key);
  if (row !== undefined) {
    return false;
  }
  await setValue(step, {
    kind: SettingChangeKinds.SET_VALUE,
    key: seed.key,
    value: seed.value,
  });
  return true;
}

/**
 * Runs one first-boot copy: every seed that finds its key free is written at
 * one new revision, which moves only when something was written. Two
 * processes copying together queue on the revision row, so the second finds
 * every key taken and writes nothing.
 */
async function seedEach<Seed>(
  db: AppDrizzle,
  seeds: readonly Seed[],
  seedOne: (step: SaveStep, seed: Seed) => Promise<string | undefined>,
): Promise<readonly string[]> {
  return db.transaction(async (tx) => {
    const current = await lockRevision(tx);
    const step: SaveStep = { tx, revision: current + 1n, savedBy: undefined };
    const copied: string[] = [];
    for (const seed of seeds) {
      // One seed after another: each reads the rows the last one wrote.
      const key = await seedOne(step, seed);
      if (key !== undefined) {
        copied.push(key);
      }
    }
    if (copied.length > 0) {
      await moveRevision(step);
    }
    return copied;
  });
}

function groupEntries(
  lists: readonly string[],
  rows: readonly (StoredSettingEntry & { readonly listKey: string })[],
): Map<string, StoredSettingEntry[]> {
  const entries = new Map<string, StoredSettingEntry[]>(
    lists.map((listKey) => [listKey, []]),
  );
  for (const { listKey, ...entry } of rows) {
    entries.get(listKey)?.push(entry);
  }
  return entries;
}

async function readAll(tx: AppDrizzle): Promise<InstanceSettingsReading> {
  const revision = await selectRevision(tx);
  const settingRows = await tx
    .select({ key: instanceSetting.key, value: instanceSetting.value })
    .from(instanceSetting);
  const entryRows = await tx
    .select({
      id: instanceSettingEntry.id,
      listKey: instanceSettingEntry.listKey,
      entryKey: instanceSettingEntry.entryKey,
      value: instanceSettingEntry.value,
    })
    .from(instanceSettingEntry)
    .orderBy(instanceSettingEntry.id);

  const settings = new Map<string, unknown>();
  const lists: string[] = [];
  for (const row of settingRows) {
    if (row.value === null) {
      lists.push(row.key);
      continue;
    }
    const value: unknown = JSON.parse(row.value);
    settings.set(row.key, value);
  }
  const parsedEntries = entryRows.map((row) => {
    const value: unknown = JSON.parse(row.value);
    return { ...row, value };
  });
  return { revision, settings, entries: groupEntries(lists, parsedEntries) };
}

/** Instance-wide and unscoped: an Instance setting belongs to no installation and no owner. */
export function createInstanceSettingsStore(
  handle: AppDatabase,
): InstanceSettingsStore {
  const db = internal(handle);

  return traceStore("instanceSettings", {
    async readRevision() {
      return selectRevision(db);
    },

    async read() {
      // One snapshot, so the revision names exactly the rows read with it.
      return db.transaction(readAll, {
        isolationLevel: "repeatable read",
        accessMode: "read only",
      });
    },

    async save({ change, readRevision, savedBy }) {
      return db.transaction(async (tx) => {
        const current = await lockRevision(tx);
        if (!(await checkChange(tx, change, readRevision))) {
          return { ok: false, error: SettingSaveFailures.STALE };
        }
        const step: SaveStep = { tx, revision: current + 1n, savedBy };
        return applyChange(step, change);
      });
    },

    async saveChanges(save) {
      try {
        return await db.transaction((tx) => applyChanges(tx, save));
      } catch (error) {
        if (error instanceof RefusedChange) {
          return { ok: false, error: error.failure };
        }
        throw error;
      }
    },

    async seedLists(seeds) {
      return seedEach(db, seeds, async (step, seed) =>
        (await seedList(step, seed)) ? seed.listKey : undefined,
      );
    },

    async seedValues(seeds) {
      return seedEach(db, seeds, async (step, seed) =>
        (await seedValue(step, seed)) ? seed.key : undefined,
      );
    },

    async tryPassphrase(attempt) {
      return db.transaction((tx) => tryPassphraseUnderLock(tx, attempt));
    },
  });
}

/**
 * Keeps the process's last reading and reads again only when the revision
 * moved. Callers that arrive together share one full read, and none is handed
 * a reading older than the revision it saw.
 */
export function createInstanceSettingsReader(
  store: Pick<InstanceSettingsStore, "readRevision" | "read">,
): InstanceSettingsReader {
  let last: InstanceSettingsReading | undefined;
  let fullRead: Promise<InstanceSettingsReading> | undefined;

  /** One full read runs at a time, so the one that just ended is the newest. */
  function keepReading(reading: InstanceSettingsReading) {
    if (last?.revision !== reading.revision) {
      last = reading;
    }
    return last;
  }

  function readShared(): Promise<InstanceSettingsReading> {
    fullRead ??= store
      .read()
      .then(keepReading)
      .finally(() => {
        fullRead = undefined;
      });
    return fullRead;
  }

  return {
    async read() {
      const revision = await store.readRevision();
      if (last?.revision === revision) {
        return last;
      }
      const reading = await readShared();
      if (reading.revision >= revision) {
        return reading;
      }
      // The shared read began before this caller's revision was saved, so
      // one that begins now is the first that can hold it.
      return readShared();
    },
  };
}
