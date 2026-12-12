import type { ScalarConfigValue } from "contract";
import {
  ConfigValueTypes,
  FullRegenerations,
  GeneratorKnobLimits,
  type FullRegeneration,
} from "types";

import type { InstanceConfigEntry } from "../../../types";
import type { ParsedDraft, SavedValue } from "../value-save/types";
import {
  MS_PER_SECOND,
  NONZERO_DIGIT,
  PLAIN_DECIMAL,
  SECONDS_TEXT,
  TIMER_DECIMALS,
  WHOLE_NUMBER,
} from "./consts";

const DEFAULT_DRAFT: ParsedDraft<undefined> = { ok: true, value: undefined };
const REFUSED: ParsedDraft<never> = { ok: false };

/** A number as its field holds it; the default is an empty field. */
export function toNumberDraft(value: number | undefined): string {
  return value === undefined ? "" : String(value);
}

/** Detail calls at once: empty for the default, else a whole number of at least the minimum, as the server's own rule has it. */
export function parseConcurrencyDraft(
  draft: string,
): ParsedDraft<number | undefined> {
  const text = draft.trim();
  if (text === "") {
    return DEFAULT_DRAFT;
  }
  const calls = WHOLE_NUMBER.test(text) ? Number(text) : Number.NaN;
  const valid =
    Number.isSafeInteger(calls) &&
    calls >= GeneratorKnobLimits.MIN_DETAIL_CONCURRENCY;
  return valid ? { ok: true, value: calls } : REFUSED;
}

/** The full brief threshold: empty for the default, else a number above the lower bound and at most the upper one, as the server's own rule has it. */
export function parseRatioDraft(
  draft: string,
): ParsedDraft<number | undefined> {
  const text = draft.trim();
  if (text === "") {
    return DEFAULT_DRAFT;
  }
  const ratio = PLAIN_DECIMAL.test(text) ? Number(text) : Number.NaN;
  const valid =
    ratio > GeneratorKnobLimits.HUGE_SPAN_RATIO_ABOVE &&
    ratio <= GeneratorKnobLimits.MAX_HUGE_SPAN_RATIO;
  return valid ? { ok: true, value: ratio } : REFUSED;
}

/** A timer stored in milliseconds, as its field shows it in seconds; the default is an empty field. */
export function toTimerDraft(ms: number | undefined): string {
  return ms === undefined ? "" : String(ms / MS_PER_SECOND);
}

/**
 * Seconds typed in a timer's field, as the milliseconds the server stores:
 * empty for the default, else a whole number of milliseconds above the
 * bound. The digits are read as text, so no float rounding moves a value.
 */
export function parseTimerDraft(
  draft: string,
): ParsedDraft<number | undefined> {
  const text = draft.trim();
  if (text === "") {
    return DEFAULT_DRAFT;
  }
  const match = SECONDS_TEXT.exec(text);
  const whole = match?.[1] ?? "";
  const fraction = match?.[2] ?? "";
  const kept = fraction.slice(0, TIMER_DECIMALS);
  const finerThanMs = NONZERO_DIGIT.test(fraction.slice(TIMER_DECIMALS));
  if (match === null || whole + fraction === "" || finerThanMs) {
    return REFUSED;
  }
  const wholeMs = Number(whole) * MS_PER_SECOND;
  const ms = wholeMs + Number(kept.padEnd(TIMER_DECIMALS, "0"));
  const valid =
    Number.isSafeInteger(ms) &&
    ms > GeneratorKnobLimits.TIMEOUT_ABOVE_MS &&
    ms <= GeneratorKnobLimits.MAX_TIMEOUT_MS;
  return valid ? { ok: true, value: ms } : REFUSED;
}

function readScalar(
  entry: InstanceConfigEntry,
): SavedValue<string | number | boolean | undefined> | undefined {
  if (entry.value === undefined) {
    return { value: undefined };
  }
  return entry.value.type === ConfigValueTypes.SCALAR
    ? { value: entry.value.scalar }
    : undefined;
}

/** A number knob's entry: no value is the default; absent for a value this bundle cannot read as a number. */
export function readSavedNumber(
  entry: InstanceConfigEntry,
): SavedValue<number | undefined> | undefined {
  const saved = readScalar(entry);
  if (saved === undefined) {
    return undefined;
  }
  const { value } = saved;
  return value === undefined || typeof value === "number"
    ? { value }
    : undefined;
}

/** An on or off knob's entry: no value is the default; absent for a value this bundle cannot read as on or off. */
export function readSavedSwitch(
  entry: InstanceConfigEntry,
): SavedValue<boolean | undefined> | undefined {
  const saved = readScalar(entry);
  if (saved === undefined) {
    return undefined;
  }
  const { value } = saved;
  return value === undefined || typeof value === "boolean"
    ? { value }
    : undefined;
}

export function isFullRegeneration(value: unknown): value is FullRegeneration {
  return Object.values(FullRegenerations).some((word) => word === value);
}

/** Full regeneration's entry: no value is the default; absent for a word this bundle predates. */
export function readSavedRegeneration(
  entry: InstanceConfigEntry,
): SavedValue<FullRegeneration | undefined> | undefined {
  const saved = readScalar(entry);
  if (saved === undefined) {
    return undefined;
  }
  const { value } = saved;
  return value === undefined || isFullRegeneration(value)
    ? { value }
    : undefined;
}

/** A knob's value as the config read answers it; the default sends none. */
export function toKnobConfigValue(
  value: string | number | boolean | undefined,
): ScalarConfigValue | undefined {
  return value === undefined
    ? undefined
    : { type: ConfigValueTypes.SCALAR, scalar: value };
}
