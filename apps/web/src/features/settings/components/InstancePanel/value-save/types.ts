import type { ScalarConfigValue } from "contract";
import type { InstanceConfigKey } from "types";

import type { ApiErrorCode } from "@web/data/apiFetch";
import type { InstanceConfigEntry } from "../../../types";
import type { ListNotice } from "../allowed-lists/types";

/** A setting's value as the config read holds it. */
export interface SavedValue<Value> {
  readonly value: Value;
}

/** A saved value with the revision of the config read it came from. */
export interface ValueReading<Value> extends SavedValue<Value> {
  readonly revision: string;
}

/**
 * What a row's controls hold, and the reading the edit started from. A save
 * names that reading's revision, so a later read on the page never hides a
 * change someone else saved while the draft was open.
 */
export interface ValueEdit<Draft, Value> {
  readonly draft: Draft;
  readonly base: ValueReading<Value>;
}

export const RowOutcomeKinds = {
  SAVED: "saved",
  /** The save was refused because the value changed since the edit began. */
  STALE: "stale",
  PROBLEM: "problem",
} as const;

export interface StaleOutcome<Value> {
  readonly kind: typeof RowOutcomeKinds.STALE;
  /** The value now saved, which the draft would replace. */
  readonly theirs: Value;
}

/** What the last save did, shown until the next edit. */
export type RowOutcome<Value> =
  | { readonly kind: typeof RowOutcomeKinds.SAVED }
  | StaleOutcome<Value>
  | {
      readonly kind: typeof RowOutcomeKinds.PROBLEM;
      readonly notice: ListNotice;
    };

/** One editor row. With no edit, its controls follow the config read. */
export interface RowState<Draft, Value> {
  readonly edit: ValueEdit<Draft, Value> | undefined;
  readonly outcome: RowOutcome<Value> | undefined;
}

export type ParsedDraft<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false };

/** How one setting moves between the config read, its row's controls and the wire. */
export interface ValueCodec<Draft, Value> {
  /** The value the read's keys hold; absent when they hold none, or one this bundle cannot read. */
  readonly readValue: (
    keys: readonly InstanceConfigEntry[],
  ) => SavedValue<Value> | undefined;
  /** The read's keys with `value` written in, as the read would answer it. */
  readonly writeValue: (
    keys: readonly InstanceConfigEntry[],
    value: Value,
  ) => readonly InstanceConfigEntry[];
  /** Whether two values are the same setting; absent compares them with `Object.is`. */
  readonly isSameValue?: ((one: Value, other: Value) => boolean) | undefined;
  readonly toDraft: (value: Value) => Draft;
  /** The value the draft would save, mirroring the server's own rule. */
  readonly parseDraft: (draft: Draft) => ParsedDraft<Value>;
}

/** A setting one config key holds, as `buildKeyCodec` turns into a `ValueCodec`. */
export interface KeyCodec<Draft, Value> {
  readonly configKey: InstanceConfigKey;
  /** The value a config entry holds; absent when this bundle cannot read it. */
  readonly readEntry: (
    entry: InstanceConfigEntry,
  ) => SavedValue<Value> | undefined;
  /** The value as the config read answers it; absent for a key the read sends no value for. */
  readonly toConfigValue: (value: Value) => ScalarConfigValue | undefined;
  readonly toDraft: (value: Value) => Draft;
  readonly parseDraft: (draft: Draft) => ParsedDraft<Value>;
}

/** The copy a refused save uses where the two settings differ. */
export interface ValueSaveCopy {
  /** The server's own rule refused the value; the page mirrors the rule, so this is a defect's fallback. */
  readonly invalid: ListNotice;
  /** Only a setting whose save can loosen the guard meets a lock. */
  readonly passphraseLocked?: ListNotice;
  /** The setting's own refusals, each in words, by code. */
  readonly refusals?: Readonly<Partial<Record<ApiErrorCode, ListNotice>>>;
}
