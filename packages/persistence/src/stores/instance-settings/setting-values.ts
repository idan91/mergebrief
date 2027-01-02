// The two single values that moved out of the config file into Instance
// settings: the daily cap and the draft wait. One stored shape and one parser
// per key, so the API, the worker and the generation store read them alike.
// The first-boot copy also carries the values another package owns.
import { eq } from "drizzle-orm";
import type { Logger } from "logging";
import { InstanceConfigKeys } from "types/instance-config";
import { type DailyCap, DailyCaps } from "types/instance-settings";
import { z } from "zod/v4";
import { type AppDatabase, type AppDrizzle } from "../../db/handle";
import { instanceSetting } from "../../schema/instance-setting";
import { createInstanceSettingsStore } from "./index";
import type { ListSeed, SettingValue, ValueSeed } from "./types";

/** A positive whole number of runs a day, or `unlimited`. */
export const dailyCapSchema = z.union([
  z.number().int().positive(),
  z.literal(DailyCaps.UNLIMITED),
]);

/** Seconds a draft PR's push waits before it runs; null is off. */
export const draftDebounceSecondsSchema = z.number().positive().nullable();

export interface SettingValues {
  readonly dailyCap: DailyCap;
  /** Null when drafts run at once, as the stored shape holds it. */
  readonly draftDebounceSeconds: number | null;
}

/** What a key with no row reads as: the file's built-in defaults. */
export const DEFAULT_SETTING_VALUES: SettingValues = {
  dailyCap: DailyCaps.DEFAULT,
  draftDebounceSeconds: null,
};

export interface SettingValuesReading {
  readonly values: SettingValues;
  /** Keys whose stored value did not parse and read as the default instead. */
  readonly unreadableKeys: readonly string[];
}

/** The config file's two values, in the file's own shape: null is unlimited or off. */
export interface FileSettingValues {
  readonly maxGenerationsPerDay: number | null;
  readonly debounceSeconds: number | null;
}

/**
 * Moved values a package above this one owns, such as the generator's: it
 * names what to copy and which stored keys it cannot read.
 */
export interface OwnedSettingValues {
  /** Each key with the value to copy while the key has no row. */
  readonly seeds: readonly (readonly [key: string, value: SettingValue])[];
  /** The owner's keys whose stored value does not parse. */
  readonly listUnreadableKeys: (
    settings: ReadonlyMap<string, unknown>,
  ) => readonly string[];
  /** Lists copied after the seeds. */
  readonly lists?: readonly ListSeed[];
}

interface ParsedValue<Value> {
  readonly value: Value;
  readonly readable: boolean;
}

function parseStored<Value>(
  settings: ReadonlyMap<string, unknown>,
  key: string,
  schema: z.ZodType<Value>,
  fallback: Value,
): ParsedValue<Value> {
  if (!settings.has(key)) {
    return { value: fallback, readable: true };
  }
  const parsed = schema.safeParse(settings.get(key));
  if (!parsed.success) {
    return { value: fallback, readable: false };
  }
  return { value: parsed.data, readable: true };
}

/**
 * Reads both values from a settings reading. A value that does not parse
 * reads as its default, so a broken cap never lifts the cap.
 */
export function readSettingValues(
  settings: ReadonlyMap<string, unknown>,
): SettingValuesReading {
  const cap = parseStored(
    settings,
    InstanceConfigKeys.DAILY_CAP,
    dailyCapSchema,
    DEFAULT_SETTING_VALUES.dailyCap,
  );
  const debounce = parseStored(
    settings,
    InstanceConfigKeys.DRAFT_DEBOUNCE,
    draftDebounceSecondsSchema,
    DEFAULT_SETTING_VALUES.draftDebounceSeconds,
  );
  const unreadableKeys: string[] = [];
  if (!cap.readable) {
    unreadableKeys.push(InstanceConfigKeys.DAILY_CAP);
  }
  if (!debounce.readable) {
    unreadableKeys.push(InstanceConfigKeys.DRAFT_DEBOUNCE);
  }
  return {
    values: { dailyCap: cap.value, draftDebounceSeconds: debounce.value },
    unreadableKeys,
  };
}

/**
 * Reads the cap alone inside the caller's transaction, for the generation
 * store's claim and charge. Same parser and same default as every reader.
 */
export async function selectDailyCap(
  executor: Pick<AppDrizzle, "select">,
): Promise<DailyCap> {
  const rows = await executor
    .select({ value: instanceSetting.value })
    .from(instanceSetting)
    .where(eq(instanceSetting.key, InstanceConfigKeys.DAILY_CAP));
  const stored = rows[0]?.value;
  // No row, or a list row with no value: the built-in default applies.
  if (stored === undefined || stored === null) {
    return DEFAULT_SETTING_VALUES.dailyCap;
  }
  const settings = new Map<string, unknown>([
    [InstanceConfigKeys.DAILY_CAP, JSON.parse(stored)],
  ]);
  return readSettingValues(settings).values.dailyCap;
}

function toValueSeeds(file: FileSettingValues): readonly ValueSeed[] {
  return [
    {
      key: InstanceConfigKeys.DAILY_CAP,
      value: file.maxGenerationsPerDay ?? DailyCaps.UNLIMITED,
    },
    { key: InstanceConfigKeys.DRAFT_DEBOUNCE, value: file.debounceSeconds },
  ];
}

function logCopied(log: Logger, keys: readonly string[]): void {
  if (keys.length > 0) {
    log.info(
      "instance settings: copied from the config file on this first boot",
      { keys },
    );
  }
}

/**
 * The first-boot copy both processes make after migrations: each value with
 * no row yet is copied from the file, defaults included, `owned` values in
 * the same write, its lists in a later one. In between, logs an error for a
 * stored value that does not parse, naming the key and never the value.
 */
export async function seedSettingValues(
  handle: AppDatabase,
  file: FileSettingValues,
  log: Logger,
  owned?: OwnedSettingValues,
): Promise<void> {
  const store = createInstanceSettingsStore(handle);
  const ownedSeeds = (owned?.seeds ?? []).map(([key, value]) => ({
    key,
    value,
  }));
  logCopied(
    log,
    await store.seedValues([...toValueSeeds(file), ...ownedSeeds]),
  );
  const reading = await store.read();
  const unreadableKeys = [
    ...readSettingValues(reading.settings).unreadableKeys,
    ...(owned?.listUnreadableKeys(reading.settings) ?? []),
  ];
  for (const key of unreadableKeys) {
    log.error(
      "instance settings: a stored value does not parse, so its built-in default applies",
      { key },
    );
  }
  // After the values: an allowlist whose hosts a stopped boot never copied
  // reads as off, never wider.
  if (owned?.lists !== undefined) {
    logCopied(log, await store.seedLists(owned.lists));
  }
}
