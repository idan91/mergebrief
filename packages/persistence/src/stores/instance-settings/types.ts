import type { Result, ValueOf } from "types/utils";
import type { ReviewerId } from "../../types";

/** Anything JSON can hold: what a setting's value or a list entry's value is stored as. */
export type SettingValue =
  | string
  | number
  | boolean
  | null
  | readonly SettingValue[]
  | { readonly [field: string]: SettingValue };

export interface StoredSettingEntry {
  readonly id: bigint;
  /** The entry's natural key inside its list, such as a GitHub id or a host. */
  readonly entryKey: string;
  /** As stored; the setting's owner parses it. */
  readonly value: unknown;
}

/** Every Instance setting as of one revision. */
export interface InstanceSettingsReading {
  readonly revision: bigint;
  /** A setting's value by key, as stored; the setting's owner parses it. */
  readonly settings: ReadonlyMap<string, unknown>;
  /** A list's entries by key; a list somebody emptied is present and empty. */
  readonly entries: ReadonlyMap<string, readonly StoredSettingEntry[]>;
}

export const SettingChangeKinds = {
  SET_VALUE: "set-value",
  ADD_ENTRY: "add-entry",
  REMOVE_ENTRY: "remove-entry",
} as const;
export type SettingChangeKind = ValueOf<typeof SettingChangeKinds>;

export interface SetValueChange {
  readonly kind: typeof SettingChangeKinds.SET_VALUE;
  /** A setting used to authorize or resolve this value, checked under the revision lock. */
  readonly dependsOn?: string | undefined;
  readonly key: string;
  readonly value: SettingValue;
}

export interface AddEntryChange {
  readonly kind: typeof SettingChangeKinds.ADD_ENTRY;
  readonly listKey: string;
  readonly entryKey: string;
  readonly value: SettingValue;
}

export interface RemoveEntryChange {
  readonly kind: typeof SettingChangeKinds.REMOVE_ENTRY;
  readonly listKey: string;
  readonly entryId: bigint;
}

export type SettingChange = SetValueChange | AddEntryChange | RemoveEntryChange;

export interface SettingSave {
  readonly change: SettingChange;
  /** The revision of the reading the change was made against. */
  readonly readRevision: bigint;
  /** The Operator saving; absent for a value the instance writes itself. */
  readonly savedBy?: ReviewerId;
}

/** Several changes saved as one: all of them at one revision, or none. */
export interface SettingsSave {
  readonly changes: readonly SettingChange[];
  /** The revision of the reading the changes were made against. */
  readonly readRevision: bigint;
  readonly savedBy?: ReviewerId;
}

export const SettingSaveFailures = {
  /** The same setting, or the same list, changed after `readRevision`. */
  STALE: "stale",
  ENTRY_EXISTS: "entry-exists",
  ENTRY_NOT_FOUND: "entry-not-found",
} as const;
export type SettingSaveFailure = ValueOf<typeof SettingSaveFailures>;

export interface SavedSetting {
  /** The revision this save moved the instance to. */
  readonly revision: bigint;
  /** The entry an add inserted or a remove deleted. */
  readonly entryId?: bigint;
}

export type SettingSaveResult = Result<SavedSetting, SettingSaveFailure>;

export interface SavedSettings {
  /** The revision the save moved the instance to; the current one for a save of no change. */
  readonly revision: bigint;
  /** The entry each add inserted, in the order of the changes. */
  readonly addedEntryIds: readonly bigint[];
}

export type SettingsSaveResult = Result<SavedSettings, SettingSaveFailure>;

interface SeedEntry {
  readonly entryKey: string;
  readonly value: SettingValue;
}

/** One list as the instance copies it on first boot, from where its key lived before. */
export interface ListSeed {
  readonly listKey: string;
  readonly entries: readonly SeedEntry[];
}

/** One value as the instance copies it on first boot, from where its key lived before. */
export interface ValueSeed {
  readonly key: string;
  readonly value: SettingValue;
}

/** How one host passphrase try ended, for the whole instance. */
export const PassphraseTryOutcomes = {
  /** Saves that need the passphrase are locked; the try was not counted. */
  LOCKED: "locked",
  WRONG: "wrong",
  CORRECT: "correct",
} as const;
export type PassphraseTryOutcome = ValueOf<typeof PassphraseTryOutcomes>;

export type PassphraseTry =
  | {
      readonly outcome: typeof PassphraseTryOutcomes.LOCKED;
      readonly lockedUntil: Date;
    }
  | { readonly outcome: typeof PassphraseTryOutcomes.WRONG }
  | { readonly outcome: typeof PassphraseTryOutcomes.CORRECT };

/** One try as the caller judges it: the store never sees the passphrase. */
export interface PassphraseAttempt {
  readonly now: Date;
  /** Called only when saves are not locked, inside the try's row lock. */
  readonly isCorrect: () => boolean;
}

export interface InstanceSettingsStore {
  /** The current revision alone: the cheap check a process makes before using its last reading. */
  readRevision(): Promise<bigint>;
  /** Every setting and every list entry, with the revision they are all read at. */
  read(): Promise<InstanceSettingsReading>;
  /**
   * Apply one change and move the revision forward by one, in one
   * transaction. Refused, with nothing written, when the setting changed
   * after `readRevision`; a change to another setting is not a conflict.
   */
  save(save: SettingSave): Promise<SettingSaveResult>;
  /**
   * Apply every change at one new revision, in one transaction, or none.
   * Each setting a change touches is checked stale against `readRevision`
   * before anything is written; a refused entry change rolls the rest back.
   * No change moves nothing and answers the current revision.
   */
  saveChanges(save: SettingsSave): Promise<SettingsSaveResult>;
  /**
   * Write each list whose key has no row yet, all at one new revision, with
   * nobody as the saver. A key that has a row is left as it is, an emptied
   * list included, so a copy happens once. Answers the keys it wrote.
   */
  seedLists(seeds: readonly ListSeed[]): Promise<readonly string[]>;
  /**
   * Write each value whose key has no row yet, all at one new revision, with
   * nobody as the saver. A key that has a row is left as it is, so a copy
   * happens once. Answers the keys it wrote.
   */
  seedValues(seeds: readonly ValueSeed[]): Promise<readonly string[]>;
  /**
   * One host passphrase try, under the lock row's `FOR UPDATE`, so tries
   * from every replica count once each. Locked answers without asking
   * `isCorrect`; correct clears the count; the wrong try that reaches the
   * limit sets the lock and still answers wrong.
   */
  tryPassphrase(attempt: PassphraseAttempt): Promise<PassphraseTry>;
}

export interface InstanceSettingsReader {
  /** The process's last reading, read again only when the revision moved. */
  read(): Promise<InstanceSettingsReading>;
}
