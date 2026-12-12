import type { TranslationKey } from "i18n";
import type { InstanceConfigKey } from "types";

import type { RetentionActionId } from "../../../writes";

/** A retention window in whole days, or `null` to keep rows forever. */
export type RetentionDays = number | null;

/** One retention window's row: the key it edits, the save it sends, its floor, the windows its menu offers, and its words. */
export interface RetentionSpec {
  readonly configKey: InstanceConfigKey;
  readonly actionId: RetentionActionId;
  /** The shortest window the server takes, in days. */
  readonly floorDays: number;
  /** The longest window the server takes, in days. */
  readonly ceilingDays: number;
  /** The windows the menu offers, shortest first; keep forever follows them. */
  readonly presetDays: readonly number[];
  readonly labelKey: TranslationKey;
  readonly hintKey: TranslationKey;
  /** Says what the next nightly purge erases under a window of `count` days. */
  readonly erasesKey: TranslationKey;
}
