import { CiModes, type NameListSetting } from "generators/trigger-conditions";
import type { TranslationKey } from "i18n";
import { TriggerViews, type TriggerView } from "../../../types";
import {
  BotVerdicts,
  ReviewBots,
  SizeMeasures,
  TriggerConditionKinds,
  type BotVerdict,
  type ReviewBot,
  type SizeMeasure,
} from "types";

import {
  ConditionPlacements,
  TriggerModes,
  type ConditionPlacement,
  type InstanceConditionKind,
  type NameListKind,
  type TriggerConditionsDraft,
  type TriggerMode,
} from "./types";

/** The rows, in the order the page lists them. */
export const INSTANCE_CONDITION_KINDS = [
  TriggerConditionKinds.READY_FOR_REVIEW,
  TriggerConditionKinds.REVIEW_REQUESTED,
  TriggerConditionKinds.CI,
  TriggerConditionKinds.BOTS,
  TriggerConditionKinds.LABELS,
  TriggerConditionKinds.TITLE_KEYWORDS,
  TriggerConditionKinds.BASE_BRANCHES,
  TriggerConditionKinds.SIZE,
] as const satisfies readonly InstanceConditionKind[];

export const TRIGGER_MODE_ORDER = [
  TriggerModes.CONDITIONS,
  TriggerModes.EVERY_PUSH,
  TriggerModes.ONLY_ON_GENERATE,
] as const satisfies readonly TriggerMode[];

export const VIEW_ORDER = [
  TriggerViews.LIST,
  TriggerViews.FLOW,
] as const satisfies readonly TriggerView[];

export const PLACEMENT_ORDER = [
  ConditionPlacements.OFF,
  ConditionPlacements.REQUIRED,
  ConditionPlacements.ANY_GROUP,
] as const satisfies readonly ConditionPlacement[];

export const BOT_ORDER: readonly ReviewBot[] = Object.values(ReviewBots);
export const VERDICT_ORDER: readonly BotVerdict[] = Object.values(BotVerdicts);
export const MEASURE_ORDER: readonly SizeMeasure[] =
  Object.values(SizeMeasures);

const NO_PLACEMENTS: Record<InstanceConditionKind, ConditionPlacement> = {
  [TriggerConditionKinds.READY_FOR_REVIEW]: ConditionPlacements.OFF,
  [TriggerConditionKinds.REVIEW_REQUESTED]: ConditionPlacements.OFF,
  [TriggerConditionKinds.CI]: ConditionPlacements.OFF,
  [TriggerConditionKinds.BOTS]: ConditionPlacements.OFF,
  [TriggerConditionKinds.LABELS]: ConditionPlacements.OFF,
  [TriggerConditionKinds.TITLE_KEYWORDS]: ConditionPlacements.OFF,
  [TriggerConditionKinds.BASE_BRANCHES]: ConditionPlacements.OFF,
  [TriggerConditionKinds.SIZE]: ConditionPlacements.OFF,
};

const NO_NAMES: NameListSetting = { include: [], exclude: [] };

/** A block with no condition set and nothing typed. */
export const EMPTY_DRAFT: TriggerConditionsDraft = {
  mode: TriggerModes.CONDITIONS,
  placements: NO_PLACEMENTS,
  values: {
    ci: { mode: CiModes.REQUIRED },
    size: {
      [SizeMeasures.CHANGED_LINES]: {},
      [SizeMeasures.ADDITIONS]: {},
      [SizeMeasures.DELETIONS]: {},
    },
    sizeText: {},
    bots: {},
    names: {
      [TriggerConditionKinds.LABELS]: NO_NAMES,
      [TriggerConditionKinds.TITLE_KEYWORDS]: NO_NAMES,
      [TriggerConditionKinds.BASE_BRANCHES]: NO_NAMES,
    },
  },
};

export const MODE_NAME_KEYS = {
  [TriggerModes.CONDITIONS]: "instance.triggerConditions.mode.conditions",
  [TriggerModes.EVERY_PUSH]: "instance.triggerConditions.mode.everyPush",
  [TriggerModes.ONLY_ON_GENERATE]:
    "instance.triggerConditions.mode.onlyOnGenerate",
} as const satisfies Record<TriggerMode, TranslationKey>;

/** What the mode does while it is not When conditions pass. */
export const MODE_NOTE_KEYS = {
  [TriggerModes.EVERY_PUSH]: "instance.triggerConditions.mode.everyPushNote",
  [TriggerModes.ONLY_ON_GENERATE]:
    "instance.triggerConditions.mode.onlyOnGenerateNote",
} as const satisfies Partial<Record<TriggerMode, TranslationKey>>;

export const VIEW_NAME_KEYS = {
  [TriggerViews.LIST]: "instance.triggerConditions.view.list",
  [TriggerViews.FLOW]: "instance.triggerConditions.view.flow",
} as const satisfies Record<TriggerView, TranslationKey>;

export const PLACEMENT_NAME_KEYS = {
  [ConditionPlacements.OFF]: "instance.triggerConditions.placement.off",
  [ConditionPlacements.REQUIRED]:
    "instance.triggerConditions.placement.required",
  [ConditionPlacements.ANY_GROUP]:
    "instance.triggerConditions.placement.anyGroup",
} as const satisfies Record<ConditionPlacement, TranslationKey>;

export const KIND_NAME_KEYS = {
  [TriggerConditionKinds.READY_FOR_REVIEW]:
    "instance.triggerConditions.kind.readyForReview",
  [TriggerConditionKinds.REVIEW_REQUESTED]:
    "instance.triggerConditions.kind.reviewRequested",
  [TriggerConditionKinds.CI]: "instance.triggerConditions.kind.ci",
  [TriggerConditionKinds.BOTS]: "instance.triggerConditions.kind.bots",
  [TriggerConditionKinds.LABELS]: "instance.triggerConditions.kind.labels",
  [TriggerConditionKinds.TITLE_KEYWORDS]:
    "instance.triggerConditions.kind.titleKeywords",
  [TriggerConditionKinds.BASE_BRANCHES]:
    "instance.triggerConditions.kind.baseBranches",
  [TriggerConditionKinds.SIZE]: "instance.triggerConditions.kind.size",
} as const satisfies Record<InstanceConditionKind, TranslationKey>;

/** One line on what the condition holds a push for, shown while it is off or has no value. */
export const KIND_ABOUT_KEYS = {
  [TriggerConditionKinds.READY_FOR_REVIEW]:
    "instance.triggerConditions.about.readyForReview",
  [TriggerConditionKinds.REVIEW_REQUESTED]:
    "instance.triggerConditions.about.reviewRequested",
  [TriggerConditionKinds.CI]: "instance.triggerConditions.about.ci",
  [TriggerConditionKinds.BOTS]: "instance.triggerConditions.about.bots",
  [TriggerConditionKinds.LABELS]: "instance.triggerConditions.about.labels",
  [TriggerConditionKinds.TITLE_KEYWORDS]:
    "instance.triggerConditions.about.titleKeywords",
  [TriggerConditionKinds.BASE_BRANCHES]:
    "instance.triggerConditions.about.baseBranches",
  [TriggerConditionKinds.SIZE]: "instance.triggerConditions.about.size",
} as const satisfies Record<InstanceConditionKind, TranslationKey>;

/** What the save's check refuses in each row, in the page's words. */
export const KIND_FAULT_KEYS = {
  [TriggerConditionKinds.READY_FOR_REVIEW]:
    "instance.triggerConditions.fault.refused",
  [TriggerConditionKinds.REVIEW_REQUESTED]:
    "instance.triggerConditions.fault.refused",
  [TriggerConditionKinds.CI]: "instance.triggerConditions.fault.ci",
  [TriggerConditionKinds.BOTS]: "instance.triggerConditions.fault.bots",
  [TriggerConditionKinds.LABELS]: "instance.triggerConditions.fault.labels",
  [TriggerConditionKinds.TITLE_KEYWORDS]:
    "instance.triggerConditions.fault.titleKeywords",
  [TriggerConditionKinds.BASE_BRANCHES]:
    "instance.triggerConditions.fault.baseBranches",
  [TriggerConditionKinds.SIZE]: "instance.triggerConditions.fault.size",
} as const satisfies Record<InstanceConditionKind, TranslationKey>;

/** The Size row's fault while a field holds text that is not a whole number. */
export const SIZE_TEXT_FAULT_KEY =
  "instance.triggerConditions.editor.sizeInvalid" satisfies TranslationKey;

export const VERDICT_NAME_KEYS = {
  [BotVerdicts.FINISHED]: "instance.triggerConditions.verdict.finished",
  [BotVerdicts.APPROVED]: "instance.triggerConditions.verdict.approved",
  [BotVerdicts.CLEAN]: "instance.triggerConditions.verdict.clean",
} as const satisfies Record<BotVerdict, TranslationKey>;

/** A bot's verdict as a read-back phrase. */
export const VERDICT_LINE_KEYS = {
  [BotVerdicts.FINISHED]: "instance.triggerConditions.bot.finished",
  [BotVerdicts.APPROVED]: "instance.triggerConditions.bot.approved",
  [BotVerdicts.CLEAN]: "instance.triggerConditions.bot.clean",
} as const satisfies Record<BotVerdict, TranslationKey>;

/** A size measure as a size editor row names it. */
export const MEASURE_NAME_KEYS = {
  [SizeMeasures.CHANGED_LINES]:
    "instance.triggerConditions.measure.changedLines",
  [SizeMeasures.ADDITIONS]: "instance.triggerConditions.measure.additions",
  [SizeMeasures.DELETIONS]: "instance.triggerConditions.measure.deletions",
} as const satisfies Record<SizeMeasure, TranslationKey>;

/** A size measure mid-sentence: the wait page's own words for it. */
export const MEASURE_INLINE_KEYS = {
  [SizeMeasures.CHANGED_LINES]:
    "triggerCondition.reason.sizeMeasure.changed-lines",
  [SizeMeasures.ADDITIONS]: "triggerCondition.reason.sizeMeasure.additions",
  [SizeMeasures.DELETIONS]: "triggerCondition.reason.sizeMeasure.deletions",
} as const satisfies Record<SizeMeasure, TranslationKey>;

/** A name list's read-back line: by its include list, by its exclude list alone, and with neither yet. */
export const NAME_LIST_LINE_KEYS = {
  [TriggerConditionKinds.LABELS]: {
    named: "instance.triggerConditions.line.labels",
    excluded: "instance.triggerConditions.line.labelsExcluded",
    empty: "instance.triggerConditions.line.labelsEmpty",
  },
  [TriggerConditionKinds.TITLE_KEYWORDS]: {
    named: "instance.triggerConditions.line.titleKeywords",
    excluded: "instance.triggerConditions.line.titleKeywordsExcluded",
    empty: "instance.triggerConditions.line.titleKeywordsEmpty",
  },
  [TriggerConditionKinds.BASE_BRANCHES]: {
    named: "instance.triggerConditions.line.baseBranches",
    excluded: "instance.triggerConditions.line.baseBranchesExcluded",
    empty: "instance.triggerConditions.line.baseBranchesEmpty",
  },
} as const satisfies Record<
  NameListKind,
  { named: TranslationKey; excluded: TranslationKey; empty: TranslationKey }
>;

/** A name list's editor: each list's field label and the placeholder that says how to add. */
export const NAME_LIST_FIELD_KEYS = {
  [TriggerConditionKinds.LABELS]: {
    include: "instance.triggerConditions.editor.labelsInclude",
    exclude: "instance.triggerConditions.editor.labelsExclude",
    placeholder: "instance.triggerConditions.editor.labelsPlaceholder",
  },
  [TriggerConditionKinds.TITLE_KEYWORDS]: {
    include: "instance.triggerConditions.editor.titleKeywordsInclude",
    exclude: "instance.triggerConditions.editor.titleKeywordsExclude",
    placeholder: "instance.triggerConditions.editor.titleKeywordsPlaceholder",
  },
  [TriggerConditionKinds.BASE_BRANCHES]: {
    include: "instance.triggerConditions.editor.baseBranchesInclude",
    exclude: "instance.triggerConditions.editor.baseBranchesExclude",
    placeholder: "instance.triggerConditions.editor.baseBranchesPlaceholder",
  },
} as const satisfies Record<
  NameListKind,
  {
    include: TranslationKey;
    exclude: TranslationKey;
    placeholder: TranslationKey;
  }
>;

/** Typed names are joined as typed, never by a locale's list words. */
export const NAME_SEPARATOR = ", ";
