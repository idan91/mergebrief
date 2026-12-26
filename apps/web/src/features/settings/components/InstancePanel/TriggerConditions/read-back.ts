import {
  CiModes,
  type NameListSetting,
  type SizeBounds,
} from "generators/trigger-conditions";
import type { TFunction } from "i18next";
import { ReviewBotNames } from "i18n";
import { TriggerConditionKinds, type SizeMeasure } from "types";

import { joinConditionNames } from "@web/utils/unmet-conditions";
import {
  ChangeMarks,
  type ChangeMark,
  type ReadBack,
  type ReadBackLine,
} from "../setting-save/types";
import {
  BOT_ORDER,
  INSTANCE_CONDITION_KINDS,
  MEASURE_INLINE_KEYS,
  MEASURE_ORDER,
  NAME_LIST_LINE_KEYS,
  NAME_SEPARATOR,
  VERDICT_LINE_KEYS,
} from "./consts";
import {
  ConditionPlacements,
  TriggerModes,
  type ConditionPlacement,
  type ConditionValues,
  type InstanceConditionKind,
  type NameListKind,
  type TriggerConditionsDraft,
} from "./types";

const ANY_GROUP_LINE_ID = "any";

function describeBound(
  t: TFunction,
  measure: SizeMeasure,
  bounds: SizeBounds,
): string | undefined {
  const words = t(MEASURE_INLINE_KEYS[measure]);
  const { min, max } = bounds;
  if (min !== undefined && max !== undefined) {
    return t("instance.triggerConditions.bound.between", {
      min,
      max,
      measure: words,
    });
  }
  if (max !== undefined) {
    return t("instance.triggerConditions.bound.atMost", {
      max,
      measure: words,
    });
  }
  if (min !== undefined) {
    return t("instance.triggerConditions.bound.atLeast", {
      min,
      measure: words,
    });
  }
  return undefined;
}

function describeBounds(t: TFunction, values: ConditionValues): string[] {
  return MEASURE_ORDER.flatMap((measure) => {
    const phrase = describeBound(t, measure, values.size[measure]);
    return phrase === undefined ? [] : [phrase];
  });
}

function describeBots(t: TFunction, values: ConditionValues): string[] {
  return BOT_ORDER.flatMap((bot) => {
    const verdict = values.bots[bot];
    if (verdict === undefined) {
      return [];
    }
    return [t(VERDICT_LINE_KEYS[verdict], { bot: ReviewBotNames[bot] })];
  });
}

function describeCiLine(t: TFunction, values: ConditionValues): string {
  const { ci } = values;
  if (ci.mode === CiModes.REQUIRED) {
    return t("instance.triggerConditions.line.ciRequired");
  }
  if (ci.checks.length === 0) {
    return t("instance.triggerConditions.line.ciNamedEmpty");
  }
  return t("instance.triggerConditions.line.ciNamed", {
    count: ci.checks.length,
    names: joinConditionNames(t, ci.checks),
  });
}

function describeNameListLine(
  t: TFunction,
  kind: NameListKind,
  { include, exclude }: NameListSetting,
): string {
  const keys = NAME_LIST_LINE_KEYS[kind];
  const excluded = {
    count: exclude.length,
    names: joinConditionNames(t, exclude),
  };
  if (include.length === 0) {
    return exclude.length === 0 ? t(keys.empty) : t(keys.excluded, excluded);
  }

  const line = t(keys.named, {
    count: include.length,
    names: joinConditionNames(t, include),
  });
  if (exclude.length === 0) {
    return line;
  }
  return t("instance.triggerConditions.line.butNot", { line, ...excluded });
}

/** One condition as a line of the read-back, said whole even where its value is still missing. */
export function describeConditionLine(
  t: TFunction,
  kind: InstanceConditionKind,
  values: ConditionValues,
): string {
  switch (kind) {
    case TriggerConditionKinds.READY_FOR_REVIEW:
      return t("instance.triggerConditions.line.readyForReview");
    case TriggerConditionKinds.REVIEW_REQUESTED:
      return t("instance.triggerConditions.line.reviewRequested");
    case TriggerConditionKinds.CI:
      return describeCiLine(t, values);
    case TriggerConditionKinds.BOTS: {
      const phrases = describeBots(t, values);
      if (phrases.length === 0) {
        return t("instance.triggerConditions.line.botsEmpty");
      }
      return phrases.join(NAME_SEPARATOR);
    }
    case TriggerConditionKinds.SIZE: {
      const bounds = describeBounds(t, values);
      if (bounds.length === 0) {
        return t("instance.triggerConditions.line.sizeEmpty");
      }
      return t("instance.triggerConditions.line.size", {
        bounds: bounds.join(NAME_SEPARATOR),
      });
    }
    default:
      return describeNameListLine(t, kind, values.names[kind]);
  }
}

function describeNamedValue(phrases: readonly string[]): string | undefined {
  return phrases.length === 0 ? undefined : phrases.join(NAME_SEPARATOR);
}

function describeNames(
  t: TFunction,
  names: readonly string[],
): string | undefined {
  return names.length === 0 ? undefined : joinConditionNames(t, names);
}

function describeNameListValue(
  t: TFunction,
  { include, exclude }: NameListSetting,
): string | undefined {
  const included = describeNames(t, include);
  if (exclude.length === 0) {
    return included;
  }
  const excluded = t("instance.triggerConditions.value.excluded", {
    count: exclude.length,
    names: joinConditionNames(t, exclude),
  });
  if (included === undefined) {
    return excluded;
  }
  return t("instance.triggerConditions.value.both", { included, excluded });
}

/** The value a row shows in place of its about line, or undefined while it has none. */
export function describeRowValue(
  t: TFunction,
  kind: InstanceConditionKind,
  values: ConditionValues,
): string | undefined {
  switch (kind) {
    case TriggerConditionKinds.READY_FOR_REVIEW:
    case TriggerConditionKinds.REVIEW_REQUESTED:
      return undefined;
    case TriggerConditionKinds.CI:
      if (values.ci.mode === CiModes.REQUIRED) {
        return t("instance.triggerConditions.value.ciRequired");
      }
      return describeNames(t, values.ci.checks);
    case TriggerConditionKinds.BOTS:
      return describeNamedValue(describeBots(t, values));
    case TriggerConditionKinds.SIZE:
      return describeNamedValue(describeBounds(t, values));
    default:
      return describeNameListValue(t, values.names[kind]);
  }
}

function listPlaced(
  draft: TriggerConditionsDraft,
  placement: ConditionPlacement,
): InstanceConditionKind[] {
  return INSTANCE_CONDITION_KINDS.filter(
    (kind) => draft.placements[kind] === placement,
  );
}

function isAnyRowSet(draft: TriggerConditionsDraft): boolean {
  return INSTANCE_CONDITION_KINDS.some(
    (kind) => draft.placements[kind] !== ConditionPlacements.OFF,
  );
}

function describeModeLead(t: TFunction, draft: TriggerConditionsDraft): string {
  const kept = isAnyRowSet(draft);
  if (draft.mode === TriggerModes.EVERY_PUSH) {
    return kept
      ? t("instance.triggerConditions.readBack.everyPushKept")
      : t("instance.triggerConditions.readBack.everyPush");
  }
  return kept
    ? t("instance.triggerConditions.readBack.onlyOnGenerateKept")
    : t("instance.triggerConditions.readBack.onlyOnGenerate");
}

type MarkLine = (
  kind: InstanceConditionKind,
  text: string,
) => ChangeMark | undefined;

const NO_MARK: MarkLine = () => undefined;

function buildConditionLines(
  t: TFunction,
  draft: TriggerConditionsDraft,
  markLine: MarkLine,
  anyGroupMark: ChangeMark | undefined,
): ReadBack {
  const toLine = (kind: InstanceConditionKind): ReadBackLine => {
    const text = describeConditionLine(t, kind, draft.values);
    return { id: kind, text, mark: markLine(kind, text) };
  };
  const required = listPlaced(draft, ConditionPlacements.REQUIRED).map(toLine);
  const anyGroup = listPlaced(draft, ConditionPlacements.ANY_GROUP).map(toLine);
  if (required.length === 0 && anyGroup.length === 0) {
    return { lead: t("instance.triggerConditions.readBack.none"), lines: [] };
  }
  if (required.length === 0) {
    const lead = t("instance.triggerConditions.readBack.anyOf");
    return { lead, lines: anyGroup };
  }
  const groupLine: ReadBackLine = {
    id: ANY_GROUP_LINE_ID,
    text: t("instance.triggerConditions.readBack.anyGroup"),
    mark: anyGroupMark,
    lines: anyGroup,
  };
  const lines = anyGroup.length === 0 ? required : [...required, groupLine];
  return { lead: t("instance.triggerConditions.readBack.allOf"), lines };
}

/** The draft as the page reads it back: a lead, then one line per condition set, the Any group nested. */
export function buildReadBack(
  t: TFunction,
  draft: TriggerConditionsDraft,
): ReadBack {
  if (draft.mode !== TriggerModes.CONDITIONS) {
    return { lead: describeModeLead(t, draft), lines: [] };
  }
  return buildConditionLines(t, draft, NO_MARK, undefined);
}

function readInForce(
  draft: TriggerConditionsDraft | undefined,
  kind: InstanceConditionKind,
): ConditionPlacement {
  if (draft?.mode !== TriggerModes.CONDITIONS) {
    return ConditionPlacements.OFF;
  }
  return draft.placements[kind];
}

/**
 * The draft read back with each line marked against the saved block: new where the saved block
 * did not set it, changed where its place or value moved, and a removed line for each condition
 * the save takes out. An unreadable saved block marks every line new.
 */
export function buildChangeReadBack(
  t: TFunction,
  saved: TriggerConditionsDraft | undefined,
  draft: TriggerConditionsDraft,
): ReadBack {
  const markLine: MarkLine = (kind, text) => {
    const before = readInForce(saved, kind);
    if (saved === undefined || before === ConditionPlacements.OFF) {
      return ChangeMarks.NEW;
    }
    const moved = before !== draft.placements[kind];
    const reworded = describeConditionLine(t, kind, saved.values) !== text;
    return moved || reworded ? ChangeMarks.CHANGED : undefined;
  };
  const groupBefore = INSTANCE_CONDITION_KINDS.some(
    (kind) => readInForce(saved, kind) === ConditionPlacements.ANY_GROUP,
  );
  const anyGroupMark = groupBefore ? undefined : ChangeMarks.NEW;
  const readBack =
    draft.mode === TriggerModes.CONDITIONS
      ? buildConditionLines(t, draft, markLine, anyGroupMark)
      : { lead: describeModeLead(t, draft), lines: [] };

  const removed: ReadBackLine[] = [];
  if (saved !== undefined) {
    for (const kind of INSTANCE_CONDITION_KINDS) {
      const wasSet = readInForce(saved, kind) !== ConditionPlacements.OFF;
      const isSet = readInForce(draft, kind) !== ConditionPlacements.OFF;
      if (wasSet && !isSet) {
        const text = describeConditionLine(t, kind, saved.values);
        removed.push({
          id: `removed-${kind}`,
          text,
          mark: ChangeMarks.REMOVED,
        });
      }
    }
  }
  return { lead: readBack.lead, lines: [...readBack.lines, ...removed] };
}
