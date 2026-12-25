import type {
  CiSetting,
  NameListSetting,
  SizeBounds,
} from "generators/trigger-conditions";
import type {
  BotVerdict,
  ReviewBot,
  SizeMeasure,
  TriggerConditionKinds,
  ValueOf,
} from "types";

/** When the instance briefs a push: the stored block's three shapes. */
export const TriggerModes = {
  /** A block of conditions. */
  CONDITIONS: "conditions",
  /** `off`, or no block at all. */
  EVERY_PUSH: "every-push",
  /** `never: on`, which stands alone. */
  ONLY_ON_GENERATE: "only-on-generate",
} as const;
export type TriggerMode = ValueOf<typeof TriggerModes>;

/** Where one condition sits in the block: not set, required, or in the Any group. */
export const ConditionPlacements = {
  OFF: "off",
  REQUIRED: "required",
  ANY_GROUP: "any",
} as const;
export type ConditionPlacement = ValueOf<typeof ConditionPlacements>;

/** The kinds the instance's block sets as rows: `never` is a mode and `paths` is set per repository only. */
export type InstanceConditionKind = Exclude<
  ValueOf<typeof TriggerConditionKinds>,
  typeof TriggerConditionKinds.NEVER | typeof TriggerConditionKinds.PATHS
>;

/** The kinds whose value is a list of names. */
export type NameListKind =
  | typeof TriggerConditionKinds.LABELS
  | typeof TriggerConditionKinds.TITLE_KEYWORDS
  | typeof TriggerConditionKinds.BASE_BRANCHES;

/** One size field: the measure and the end of its bounds it sets. */
export type SizeFieldKey = `${SizeMeasure}.${keyof SizeBounds}`;

/** Every value a row can hold, kept while its row is off so switching it back on restores it. */
export interface ConditionValues {
  readonly ci: CiSetting;
  readonly size: Readonly<Record<SizeMeasure, SizeBounds>>;
  /** Size fields' text as typed; text that is not a whole number leaves its bound as it was and faults the row. */
  readonly sizeText: Readonly<Partial<Record<SizeFieldKey, string>>>;
  readonly bots: Readonly<Partial<Record<ReviewBot, BotVerdict>>>;
  readonly names: Readonly<Record<NameListKind, NameListSetting>>;
}

/** The block as the page edits it. */
export interface TriggerConditionsDraft {
  readonly mode: TriggerMode;
  readonly placements: Readonly<
    Record<InstanceConditionKind, ConditionPlacement>
  >;
  readonly values: ConditionValues;
}

/** Where the save's check refuses the draft, by the part of the page that marks it. */
export interface ConditionFaults {
  /** No condition is set while the mode needs one. */
  readonly empty: boolean;
  /** The Any group holds fewer than two conditions. */
  readonly anyGroup: boolean;
  readonly kinds: ReadonlySet<InstanceConditionKind>;
}

/** The saved block as the page reads it; undefined where the stored block cannot be read. */
export type SavedConditions = TriggerConditionsDraft | undefined;

/** How the pull request last tried bears on one row. */
export interface TrialMark {
  readonly met: boolean;
  /** Met or not met, and on which pull request, for assistive tech; the mark itself is an icon. */
  readonly label: string;
  /** What held the row on that pull request, in place of its line; absent when met. */
  readonly line: string | undefined;
}

/** One row as the list draws it. */
export interface ConditionRowView {
  readonly kind: InstanceConditionKind;
  readonly name: string;
  /** What the condition holds a push for while the row is off or has no value; its value once set. */
  readonly line: string;
  /** What the save would refuse in the row, while the draft holds a fault there. */
  readonly fault: string | undefined;
  readonly placement: ConditionPlacement;
  /** The row has an editor; Out of draft and Review requested take no value. */
  readonly takesValue: boolean;
  /** Its mark for the pull request last tried, while that try matches the draft. */
  readonly mark: TrialMark | undefined;
}

/** A size field's text read as a bound: a whole number, none, or text the save would refuse. */
export type TypedBound =
  | { readonly ok: true; readonly bound: number | undefined }
  | { readonly ok: false };
