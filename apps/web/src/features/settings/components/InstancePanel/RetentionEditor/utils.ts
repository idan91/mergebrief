import type { ScalarConfigValue } from "contract";
import type { TFunction } from "i18next";
import { ConfigValueTypes } from "types";

import type { InstanceConfigEntry } from "../../../types";
import type { ReadBack } from "../setting-save/types";
import type { ParsedDraft, SavedValue, ValueCodec } from "../value-save/types";
import { buildKeyCodec } from "../value-save/utils";
import { FOREVER_OPTION } from "./consts";
import type { RetentionDays, RetentionSpec } from "./types";

const WHOLE_NUMBER = /^\d+$/;
const SPACES = /\s+/g;

/** The window a config entry holds: no value is keep forever. Absent for a value this bundle cannot read as days. */
export function readSavedRetention(
  entry: InstanceConfigEntry,
): SavedValue<RetentionDays> | undefined {
  if (entry.value === undefined) {
    return { value: null };
  }
  const { value } = entry;
  return value.type === ConfigValueTypes.SCALAR &&
    typeof value.scalar === "number"
    ? { value: value.scalar }
    : undefined;
}

function toRetentionConfigValue(
  days: RetentionDays,
): ScalarConfigValue | undefined {
  return days === null
    ? undefined
    : { type: ConfigValueTypes.SCALAR, scalar: days };
}

export function toRetentionDraft(days: RetentionDays): string {
  return days === null ? FOREVER_OPTION : String(days);
}

/** The window a menu value would save: keep forever, or whole days from the spec's floor to its ceiling, as the server's own rule has it. */
export function parseRetentionDraft(
  spec: RetentionSpec,
  draft: string,
): ParsedDraft<RetentionDays> {
  if (draft === FOREVER_OPTION) {
    return { ok: true, value: null };
  }
  const days = WHOLE_NUMBER.test(draft) ? Number(draft) : Number.NaN;
  const inWindow = days >= spec.floorDays && days <= spec.ceilingDays;
  const valid = Number.isSafeInteger(days) && inWindow;
  return valid ? { ok: true, value: days } : { ok: false };
}

export function buildRetentionCodec(
  spec: RetentionSpec,
): ValueCodec<string, RetentionDays> {
  return buildKeyCodec({
    configKey: spec.configKey,
    readEntry: readSavedRetention,
    toConfigValue: toRetentionConfigValue,
    toDraft: toRetentionDraft,
    parseDraft: (draft) => parseRetentionDraft(spec, draft),
  });
}

/** The menu's windows: the presets, with the stored window and the chosen one where neither is a preset, shortest first. */
export function listRetentionDays(
  spec: RetentionSpec,
  shown: readonly RetentionDays[],
): readonly number[] {
  const extra = shown.filter(
    (days): days is number => days !== null && days >= spec.floorDays,
  );
  const all = new Set([...spec.presetDays, ...extra]);
  return [...all].toSorted((one, other) => one - other);
}

/** A window in words, for the menu and the lines that name a change. */
export function describeRetention(t: TFunction, days: RetentionDays): string {
  return days === null
    ? t("instance.retention.forever")
    : t("instance.retention.days", { count: days });
}

/** Whether the typed text is the phrase, ignoring case and runs of spaces. */
export function matchesConfirmation(typed: string, phrase: string): boolean {
  const normalise = (text: string) =>
    text.trim().replace(SPACES, " ").toLocaleLowerCase();
  return normalise(typed) === normalise(phrase);
}

/** What the next nightly purge erases under a window. */
export function describePurge(
  t: TFunction,
  spec: RetentionSpec,
  days: RetentionDays,
): string {
  return days === null
    ? t("instance.retention.erasesNothing")
    : t(spec.erasesKey, { count: days });
}

/** When rows go, as lines under the dialog's change: never at the save, and at the next nightly purge under the new window. */
export function describeRetentionErasure(
  t: TFunction,
  spec: RetentionSpec,
  days: RetentionDays,
): ReadBack {
  const purge = describePurge(t, spec, days);
  return {
    lead: t("instance.retention.readBack.lead"),
    lines: [
      { id: "save", text: t("instance.retention.readBack.save") },
      { id: "purge", text: purge },
    ],
  };
}
