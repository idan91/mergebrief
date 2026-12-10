import type { DraftDebounceSavedResponse, ScalarConfigValue } from "contract";
import type { TFunction } from "i18next";
import { ConfigValueTypes } from "types";

import type { InstanceConfigEntry } from "../../../types";
import type {
  ParsedDraft,
  SavedValue,
  ValueReading,
} from "../value-save/types";

/** The draft wait in seconds; absent when a draft's push waits no extra time. */
export type DraftWait = number | undefined;

const PLAIN_DECIMAL = /^(\d+\.?\d*|\.\d+)$/;

export function toWaitDraft(wait: DraftWait): string {
  return wait === undefined ? "" : String(wait);
}

/** The wait the field would save: no wait when empty, else a number of seconds above 0, as the server's own rule has it. */
export function parseWaitDraft(draft: string): ParsedDraft<DraftWait> {
  const text = draft.trim();
  if (text === "") {
    return { ok: true, value: undefined };
  }
  const seconds = PLAIN_DECIMAL.test(text) ? Number(text) : Number.NaN;
  const valid = Number.isFinite(seconds) && seconds > 0;
  return valid ? { ok: true, value: seconds } : { ok: false };
}

/** The wait a config entry holds, which sends no value for no wait; absent for a value this bundle cannot read as seconds. */
export function readSavedWait(
  entry: InstanceConfigEntry,
): SavedValue<DraftWait> | undefined {
  if (entry.value === undefined) {
    return { value: undefined };
  }
  if (entry.value.type !== ConfigValueTypes.SCALAR) {
    return undefined;
  }
  const { scalar } = entry.value;
  return typeof scalar === "number" ? { value: scalar } : undefined;
}

export function toWaitConfigValue(
  wait: DraftWait,
): ScalarConfigValue | undefined {
  return wait === undefined
    ? undefined
    : { type: ConfigValueTypes.SCALAR, scalar: wait };
}

/** A save's answer as the row holds it: the wire's `null` is no wait. */
export function toWaitReading(
  answer: DraftDebounceSavedResponse,
): ValueReading<DraftWait> {
  return { revision: answer.revision, value: answer.value ?? undefined };
}

/** A wait in words, for the lines that name a change. */
export function describeWait(t: TFunction, wait: DraftWait): string {
  return wait === undefined
    ? t("instance.draftWait.noWait")
    : t("instance.draftWait.seconds", { count: wait });
}
