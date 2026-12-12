import type { ScalarConfigValue } from "contract";
import type { TFunction } from "i18next";
import { ConfigValueTypes, DailyCaps, type DailyCap } from "types";

import type { InstanceConfigEntry } from "../../../types";
import type { ParsedDraft, SavedValue } from "../value-save/types";

/** What the cap's two controls hold. The number stays typed while the box is ticked. */
export interface CapDraft {
  readonly text: string;
  readonly unlimited: boolean;
}

const MIN_DAILY_CAP = 1;
const WHOLE_NUMBER = /^\d+$/;

export function toCapDraft(cap: DailyCap): CapDraft {
  return cap === DailyCaps.UNLIMITED
    ? { text: "", unlimited: true }
    : { text: String(cap), unlimited: false };
}

/** The cap the controls would save: `unlimited` when the box is ticked, else a whole number of 1 or more, as the server's own rule has it. */
export function parseCapDraft(draft: CapDraft): ParsedDraft<DailyCap> {
  if (draft.unlimited) {
    return { ok: true, value: DailyCaps.UNLIMITED };
  }
  const text = draft.text.trim();
  const cap = WHOLE_NUMBER.test(text) ? Number(text) : Number.NaN;
  const valid = Number.isSafeInteger(cap) && cap >= MIN_DAILY_CAP;
  return valid ? { ok: true, value: cap } : { ok: false };
}

/** The cap a config entry holds; absent for a value this bundle cannot read as a cap. */
export function readSavedCap(
  entry: InstanceConfigEntry,
): SavedValue<DailyCap> | undefined {
  if (entry.value?.type !== ConfigValueTypes.SCALAR) {
    return undefined;
  }
  const { scalar } = entry.value;
  const isCap = typeof scalar === "number" || scalar === DailyCaps.UNLIMITED;
  return isCap ? { value: scalar } : undefined;
}

export function toCapConfigValue(cap: DailyCap): ScalarConfigValue {
  return { type: ConfigValueTypes.SCALAR, scalar: cap };
}

/** A cap in words, for the lines that name a change. */
export function describeCap(t: TFunction, cap: DailyCap): string {
  return cap === DailyCaps.UNLIMITED
    ? t("instance.dailyCap.noCap")
    : String(cap);
}
