import type {
  BotVerdict,
  ReviewBot,
  SizeMeasure,
  StoredTriggerConditions,
  TriggerConditionKind,
  TriggerConditionKinds,
  TriggerConditionSetter,
} from "types/trigger-conditions";

import type { ANY_KEY, CONFIG_KEYS } from "./schemas";

/** Inclusive bounds; at least one is set. */
export interface SizeBounds {
  readonly min?: number;
  readonly max?: number;
}

export type SizeSetting = Readonly<Partial<Record<SizeMeasure, SizeBounds>>>;

export type BotsSetting = Readonly<Partial<Record<ReviewBot, BotVerdict>>>;

export const CiModes = {
  REQUIRED: "required",
  NAMED: "named",
} as const;

export interface CiRequiredSetting {
  readonly mode: typeof CiModes.REQUIRED;
}
export interface CiNamedSetting {
  readonly mode: typeof CiModes.NAMED;
  readonly checks: readonly string[];
}
export type CiSetting = CiRequiredSetting | CiNamedSetting;

/**
 * Meets when a name in `include` matches, or `include` is empty, and none in
 * `exclude` does. At least one list holds a name.
 */
export interface NameListSetting {
  readonly include: readonly string[];
  readonly exclude: readonly string[];
}

/** What each kind's setting holds once parsed. */
export interface TriggerConditionValues {
  readonly [TriggerConditionKinds.READY_FOR_REVIEW]: true;
  readonly [TriggerConditionKinds.NEVER]: true;
  readonly [TriggerConditionKinds.SIZE]: SizeSetting;
  readonly [TriggerConditionKinds.BOTS]: BotsSetting;
  readonly [TriggerConditionKinds.REVIEW_REQUESTED]: true;
  readonly [TriggerConditionKinds.CI]: CiSetting;
  readonly [TriggerConditionKinds.PATHS]: NameListSetting;
  readonly [TriggerConditionKinds.LABELS]: NameListSetting;
  readonly [TriggerConditionKinds.TITLE_KEYWORDS]: NameListSetting;
  readonly [TriggerConditionKinds.BASE_BRANCHES]: NameListSetting;
}

/** One configured condition: its kind and the value that kind takes. */
export type TriggerConditionSetting = {
  readonly [Kind in TriggerConditionKind]: {
    readonly kind: Kind;
    readonly value: TriggerConditionValues[Kind];
  };
}[TriggerConditionKind];

export interface TriggerConditionsSwitchedOff {
  readonly off: true;
}

export interface TriggerConditionsList {
  readonly off: false;
  /** Every one must pass. */
  readonly all: readonly TriggerConditionSetting[];
  /** One passing is enough; never one kind alone in a file. */
  readonly any: readonly TriggerConditionSetting[];
  /** Kinds this file switches off, so an inherited one drops. */
  readonly dropped: readonly TriggerConditionKind[];
}

/** One file's `triggerConditions:` block, parsed. */
export type TriggerConditionsBlock =
  | TriggerConditionsSwitchedOff
  | TriggerConditionsList;

export interface EffectiveCondition {
  readonly setting: TriggerConditionSetting;
  readonly setBy: TriggerConditionSetter;
}

/** The conditions a push meets after the instance and repo blocks merge. */
export interface EffectiveTriggerConditions {
  readonly all: readonly EffectiveCondition[];
  readonly any: readonly EffectiveCondition[];
}

/** A YAML key from `CONFIG_KEYS`, or `any`: an issue's path never holds author text. */
export type TriggerConditionsPathSegment =
  | keyof typeof CONFIG_KEYS
  | typeof ANY_KEY;

/** One refused part of a block: where it sits, and the line an operator reads. */
export interface TriggerConditionsIssue {
  readonly path: readonly TriggerConditionsPathSegment[];
  readonly message: string;
}

/** The first-boot copy of the file's block; null when the file sets none. */
export type TriggerConditionsSeed = readonly [
  key: string,
  value: StoredTriggerConditions | null,
];

/** The stored block, parsed; no block is none. */
export interface ReadableTriggerConditions {
  readonly unreadable: false;
  readonly block?: TriggerConditionsBlock;
}

/** A stored value the check a save runs refuses: never read as none. */
export interface UnreadableTriggerConditions {
  readonly unreadable: true;
}

/** The stored block in one of three states: a block, none, or unreadable. */
export type StoredTriggerConditionsReading =
  | ReadableTriggerConditions
  | UnreadableTriggerConditions;
