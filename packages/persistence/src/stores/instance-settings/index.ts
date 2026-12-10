// Instance settings, instance-wide and never behind a scope: the keys an
// Operator changes on the Instance tab. Saves are serialized on the one
// `instance_revision` row, which every save locks first and moves forward
// by one, so a reading's revision names exactly the saves it holds.
import { and, eq } from "drizzle-orm";
import { type AppDatabase, type AppDrizzle, internal } from "../../db/handle";
import { instanceRevision } from "../../schema/instance-revision";
import { instanceSetting } from "../../schema/instance-setting";
import { instanceSettingEntry } from "../../schema/instance-setting-entry";
import type { ReviewerId } from "../../types";
import { traceStore } from "../trace-store";
import {
  SettingChangeKinds,
  SettingSaveFailures,
  type AddEntryChange,
  type InstanceSettingsReader,
  type InstanceSettingsReading,
  type InstanceSettingsStore,
  type RemoveEntryChange,
  type SetValueChange,
  type SettingChange,
  type SettingSaveResult,
  type StoredSettingEntry,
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

async function isChangedSince(
  tx: AppDrizzle,
  key: string,
  readRevision: bigint,
): Promise<boolean> {
  const rows = await tx
    .select({ changedAtRevision: instanceSetting.changedAtRevision })
    .from(instanceSetting)
    .where(eq(instanceSetting.key, key));
  const changedAtRevision = rows[0]?.changedAtRevision;
  return changedAtRevision !== undefined && changedAtRevision > readRevision;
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

/** Writes the change at the step's revision; a refused entry change writes nothing. */
async function applyChange(
  step: SaveStep,
  change: SettingChange,
): Promise<SettingSaveResult> {
  if (change.kind === SettingChangeKinds.SET_VALUE) {
    await setValue(step, change);
    await moveRevision(step);
    return { ok: true, value: { revision: step.revision } };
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
  await moveRevision(step);
  return { ok: true, value: { revision: step.revision, entryId } };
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
        const key = resolveSettingKey(change);
        if (await isChangedSince(tx, key, readRevision)) {
          return { ok: false, error: SettingSaveFailures.STALE };
        }
        const step: SaveStep = { tx, revision: current + 1n, savedBy };
        return applyChange(step, change);
      });
    },
  });
}

/** Keeps the process's last reading and reads again only when the revision moved. */
export function createInstanceSettingsReader(
  store: InstanceSettingsStore,
): InstanceSettingsReader {
  let last: InstanceSettingsReading | undefined;

  return {
    async read() {
      const revision = await store.readRevision();
      if (last === undefined || last.revision !== revision) {
        last = await store.read();
      }
      return last;
    },
  };
}
