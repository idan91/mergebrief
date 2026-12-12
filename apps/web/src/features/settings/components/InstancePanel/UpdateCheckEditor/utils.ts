import type { ScalarConfigValue } from "contract";
import type { TFunction } from "i18next";
import { ConfigValueTypes } from "types";

import type { InstanceConfigEntry } from "../../../types";
import type { ParsedDraft, SavedValue } from "../value-save/types";

/** The switch a config entry holds; absent for a value this bundle cannot read as on or off. */
export function readSavedUpdateCheck(
  entry: InstanceConfigEntry,
): SavedValue<boolean> | undefined {
  const { value } = entry;
  return value?.type === ConfigValueTypes.SCALAR &&
    typeof value.scalar === "boolean"
    ? { value: value.scalar }
    : undefined;
}

export function toUpdateCheckConfigValue(enabled: boolean): ScalarConfigValue {
  return { type: ConfigValueTypes.SCALAR, scalar: enabled };
}

export function parseUpdateCheckDraft(draft: boolean): ParsedDraft<boolean> {
  return { ok: true, value: draft };
}

/** The switch in words, for the lines that name a change. */
export function describeUpdateCheck(t: TFunction, enabled: boolean): string {
  return enabled ? t("instance.value.on") : t("instance.value.off");
}
