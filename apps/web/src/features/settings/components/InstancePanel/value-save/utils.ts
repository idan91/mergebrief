import { ApiError, ApiErrorCodes, isSignInRequired } from "@web/data/apiFetch";
import type {
  ConfigValue,
  InstanceConfigEntry,
  InstanceConfigReadout,
} from "../../../types";
import { GITHUB_UNAVAILABLE, SIGNED_OUT } from "../allowed-lists/consts";
import type { ListNotice } from "../allowed-lists/types";
import { CLEAN_ROW, VALUE_NOT_OPERATOR, VALUE_UNCONFIRMED } from "./consts";
import {
  RowOutcomeKinds,
  type KeyCodec,
  type ParsedDraft,
  type RowState,
  type SavedValue,
  type ValueCodec,
  type ValueEdit,
  type ValueReading,
  type ValueSaveCopy,
} from "./types";

type DraftParser<Draft, Value> = (draft: Draft) => ParsedDraft<Value>;
type ValueComparer<Value> = (one: Value, other: Value) => boolean;

/** Whether the draft would change the value its edit started from; a draft that cannot be saved counts. */
export function isDirtyEdit<Draft, Value>(
  edit: ValueEdit<Draft, Value>,
  parseDraft: DraftParser<Draft, Value>,
  isSame: ValueComparer<Value> = Object.is,
): boolean {
  const parsed = parseDraft(edit.draft);
  return !parsed.ok || !isSame(parsed.value, edit.base.value);
}

/**
 * The edit that still stands against the latest read. A draft that changes
 * nothing stands only while the read still holds the value it started from:
 * once someone else saves another, the row follows the read again.
 */
export function pickLiveEdit<Draft, Value>(
  edit: ValueEdit<Draft, Value> | undefined,
  read: ValueReading<Value>,
  parseDraft: DraftParser<Draft, Value>,
  isSame: ValueComparer<Value> = Object.is,
): ValueEdit<Draft, Value> | undefined {
  if (edit === undefined) {
    return undefined;
  }
  const unmoved = isSame(read.value, edit.base.value);
  return unmoved || isDirtyEdit(edit, parseDraft, isSame) ? edit : undefined;
}

/** A typed draft: it keeps the reading the edit began on, and the last save's outcome goes. */
export function editDraft<Draft, Value>(
  liveEdit: ValueEdit<Draft, Value> | undefined,
  draft: Draft,
  read: ValueReading<Value>,
): RowState<Draft, Value> {
  return { edit: { draft, base: liveEdit?.base ?? read }, outcome: undefined };
}

export function markSaved<Draft, Value>(): RowState<Draft, Value> {
  return { edit: undefined, outcome: { kind: RowOutcomeKinds.SAVED } };
}

/**
 * A save that landed. The row is clean and says Saved, unless the Operator
 * typed on while it was out: that draft stays, as an edit of the value just
 * stored, so the next save names the revision the answer gave.
 */
export function settleSaved<Draft, Value>(
  state: RowState<Draft, Value>,
  sent: Draft,
  answer: ValueReading<Value>,
): RowState<Draft, Value> {
  const typed = state.edit;
  if (typed === undefined || Object.is(typed.draft, sent)) {
    return markSaved();
  }
  return { edit: { draft: typed.draft, base: answer }, outcome: undefined };
}

/** The draft stays in the field under a line that says why it was not saved. */
export function markProblem<Draft, Value>(
  state: RowState<Draft, Value>,
  notice: ListNotice,
): RowState<Draft, Value> {
  return {
    edit: state.edit,
    outcome: { kind: RowOutcomeKinds.PROBLEM, notice },
  };
}

/**
 * A save refused as stale, once the config is read again: the draft moves
 * onto the fresh reading and the row says both values. A draft the fresh
 * reading already holds is simply saved, so the row is clean.
 */
export function markStale<Draft, Value>(
  state: RowState<Draft, Value>,
  fresh: ValueReading<Value>,
  parseDraft: DraftParser<Draft, Value>,
  isSame: ValueComparer<Value> = Object.is,
): RowState<Draft, Value> {
  if (state.edit === undefined) {
    return state;
  }
  const rebased = { draft: state.edit.draft, base: fresh };
  if (!isDirtyEdit(rebased, parseDraft, isSame)) {
    return CLEAN_ROW;
  }
  return {
    edit: rebased,
    outcome: { kind: RowOutcomeKinds.STALE, theirs: fresh.value },
  };
}

/** The draft stays and what the last save did goes: a new try, or the Operator's own value kept over the one now stored. */
export function clearOutcome<Draft, Value>(
  state: RowState<Draft, Value>,
): RowState<Draft, Value> {
  return { edit: state.edit, outcome: undefined };
}

/** Why a save was refused, or that nobody can tell whether it landed. A sign-in too old, a passphrase missing or wrong, and a value changed since the read never reach here. */
export function explainValueSaveFailure(
  error: unknown,
  copy: ValueSaveCopy,
): ListNotice {
  if (!(error instanceof ApiError)) {
    return VALUE_UNCONFIRMED;
  }
  if (isSignInRequired(error.code)) {
    return SIGNED_OUT;
  }
  const refusal = copy.refusals?.[error.code];
  if (refusal !== undefined) {
    return refusal;
  }
  switch (error.code) {
    case ApiErrorCodes.OPERATOR_ONLY:
    case ApiErrorCodes.HUMAN_ONLY: {
      return VALUE_NOT_OPERATOR;
    }
    case ApiErrorCodes.INVALID_REQUEST:
    case ApiErrorCodes.DAILY_CAP_INVALID:
    case ApiErrorCodes.DRAFT_DEBOUNCE_INVALID: {
      return copy.invalid;
    }
    case ApiErrorCodes.GITHUB_UNAVAILABLE: {
      return GITHUB_UNAVAILABLE;
    }
    case ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED: {
      return copy.passphraseLocked ?? VALUE_UNCONFIRMED;
    }
    default: {
      return VALUE_UNCONFIRMED;
    }
  }
}

export function isStaleRefusal(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.code === ApiErrorCodes.SETTING_CHANGED_SINCE_READ
  );
}

/** The setting's value in a config read, with the read's revision; absent when the read does not hold it or this bundle cannot read it. */
export function readValueReading<Draft, Value>(
  readout: InstanceConfigReadout,
  codec: ValueCodec<Draft, Value>,
): ValueReading<Value> | undefined {
  const saved = codec.readValue(readout.keys);
  return saved === undefined
    ? undefined
    : { value: saved.value, revision: readout.revision };
}

/** A config entry holding `value`: the value replaced, or left out where the read sends none. */
export function withEntryValue(
  entry: InstanceConfigEntry,
  value: ConfigValue | undefined,
): InstanceConfigEntry {
  const { value: _replaced, ...kept } = entry;
  return value === undefined ? kept : { ...kept, value };
}

/** A codec for a setting one config key holds. */
export function buildKeyCodec<Draft, Value>(
  codec: KeyCodec<Draft, Value>,
): ValueCodec<Draft, Value> {
  return {
    readValue: (keys) => {
      const entry = keys.find((item) => item.key === codec.configKey);
      return entry === undefined ? undefined : codec.readEntry(entry);
    },
    writeValue: (keys, value) =>
      keys.map((entry) =>
        entry.key === codec.configKey
          ? withEntryValue(entry, codec.toConfigValue(value))
          : entry,
      ),
    toDraft: codec.toDraft,
    parseDraft: codec.parseDraft,
  };
}

/**
 * The config read with one setting's saved value written in. The read's
 * revision stays: it is the revision every other value in it was read at,
 * and moving it would let another row's save hide a change to its own key.
 */
export function withSavedValue<Draft, Value>(
  readout: InstanceConfigReadout,
  codec: ValueCodec<Draft, Value>,
  saved: SavedValue<Value>,
): InstanceConfigReadout {
  return { ...readout, keys: codec.writeValue(readout.keys, saved.value) };
}

/** Whether `revision` is later than `other`. Both are whole numbers in decimal with no leading zero, as the server writes them. */
function isLaterRevision(revision: string, other: string): boolean {
  return revision.length === other.length
    ? revision > other
    : revision.length > other.length;
}

/**
 * What a row holds as its setting's value now: the config read, or the
 * answer to the row's own last save while the read is still older than it.
 * A read at that save's revision or later may hold a newer value.
 */
export function pickLatestReading<Value>(
  read: ValueReading<Value>,
  ownSave: ValueReading<Value> | undefined,
): ValueReading<Value> {
  if (ownSave === undefined) {
    return read;
  }
  return isLaterRevision(ownSave.revision, read.revision) ? ownSave : read;
}
