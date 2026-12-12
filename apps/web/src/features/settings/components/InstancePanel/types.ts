import type { TranslationKey } from "i18n";
import type { InstanceConfigKey, ValueOf } from "types";

import type { InstanceConfigEntry, InstanceSectionId } from "../../types";

/** How close today's started runs sit to the daily cap. */
export const SpendLevels = {
  UNCAPPED: "uncapped",
  CLEAR: "clear",
  NEAR: "near",
  CAPPED: "capped",
} as const;
export type SpendLevel = ValueOf<typeof SpendLevels>;

/** The sentence that says a capped Instance's count. */
export type CountSentenceKey =
  | "spend.startedOfCap"
  | "spend.allUsed"
  | "spend.overCap";

/** A spend read as the panel says it: the level and when the count resets. */
export interface SpendReading {
  readonly level: SpendLevel;
  readonly resetLocal: string;
  readonly resetUtc: string;
  /** `in 6 hours`, in the viewer's locale. */
  readonly resetRelative: string;
  /** The viewer's clock reads the reset as UTC does, so one time says it. */
  readonly localIsUtc: boolean;
  /** When the shown count was read, on the viewer's clock. */
  readonly readAtLocal: string;
}

/** The groups an Operator edits on the page instead of reading as rows. */
export const InstanceEditors = {
  ALLOWED_ACCOUNTS: "allowed-accounts",
  ALLOWED_PEOPLE: "allowed-people",
  /** The four attachment limits as one form. */
  ATTACHMENTS: "attachments",
  CONNECTIONS: "connections",
  /** The provider, model and effort as one form over the group's other rows. */
  GENERATOR: "generator",
  LINK_FETCH: "link-fetch",
  /** The stored trackers as rows an Operator adds, edits and removes. */
  TRACKERS: "trackers",
  /** The trigger conditions block as one form over the group's other rows. */
  TRIGGER_CONDITIONS: "trigger-conditions",
} as const;
export type InstanceEditor = ValueOf<typeof InstanceEditors>;

/** One group of rows on a sub-tab; a group the server sent no key of is left out. */
export interface InstanceGroup {
  readonly id: string;
  /** Absent where the rows sit under a heading another part of the tab draws. */
  readonly headingKey?: TranslationKey;
  /** The keys the group's editor saves, shown as read-only rows where this bundle cannot hand them to it. */
  readonly keys: readonly InstanceConfigKey[];
  /** Keys an Operator edits on the page, each a row with its control. */
  readonly editedKeys?: readonly InstanceConfigKey[];
  /** Rows behind an Advanced disclosure. */
  readonly advancedKeys?: readonly InstanceConfigKey[];
  /** The editor that stands in for the group's rows; the Connections list draws them under itself. */
  readonly editor?: InstanceEditor;
}

/** A group's key the config read sent, with what the read holds for it. */
export interface PresentKey {
  readonly configKey: InstanceConfigKey;
  readonly entry: InstanceConfigEntry;
}

/** One Instance sub-tab: its label, its groups in order, and the keys that change only on the host. */
export interface InstanceSection {
  readonly id: InstanceSectionId;
  readonly labelKey: TranslationKey;
  readonly groups: readonly InstanceGroup[];
  /** Keys the page shows and never edits, in one list under the groups. */
  readonly hostKeys: readonly InstanceConfigKey[];
}
