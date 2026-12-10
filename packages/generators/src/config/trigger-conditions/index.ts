import {
  TriggerConditionSetters,
  type TriggerConditionKind,
  type TriggerConditionSetter,
} from "types";

import type {
  EffectiveCondition,
  EffectiveTriggerConditions,
  TriggerConditionSetting,
  TriggerConditionsBlock,
} from "./types";

function tagSetBy(
  settings: readonly TriggerConditionSetting[],
  setBy: TriggerConditionSetter,
): EffectiveCondition[] {
  return settings.map((setting) => ({ setting, setBy }));
}

function namesKind(
  block: TriggerConditionsBlock,
  kind: TriggerConditionKind,
): boolean {
  if (block.off) {
    return false;
  }
  const isKind = (setting: TriggerConditionSetting) => setting.kind === kind;
  const blockNamesKind =
    block.dropped.includes(kind) ||
    block.all.some(isKind) ||
    block.any.some(isKind);
  return blockNamesKind;
}

/**
 * Per kind, the repo's setting replaces the instance's, its place (in or
 * out of `any`) travelling with it; a kind the repo never names is
 * inherited. An `any` group left with one member is that member alone.
 */
export function resolveEffectiveTriggerConditions(
  instance: TriggerConditionsBlock | undefined,
  repo: TriggerConditionsBlock | undefined,
): EffectiveTriggerConditions {
  if (repo?.off === true) {
    return { all: [], any: [] };
  }

  const all: EffectiveCondition[] = [];
  const any: EffectiveCondition[] = [];
  if (instance !== undefined && !instance.off) {
    const isInherited = (setting: TriggerConditionSetting) =>
      repo === undefined || !namesKind(repo, setting.kind);
    const inheritedAll = instance.all.filter(isInherited);
    const inheritedAny = instance.any.filter(isInherited);
    all.push(...tagSetBy(inheritedAll, TriggerConditionSetters.INSTANCE));
    any.push(...tagSetBy(inheritedAny, TriggerConditionSetters.INSTANCE));
  }
  if (repo !== undefined) {
    all.push(...tagSetBy(repo.all, TriggerConditionSetters.REPO));
    any.push(...tagSetBy(repo.any, TriggerConditionSetters.REPO));
  }

  if (any.length === 1) {
    return { all: [...all, ...any], any: [] };
  }
  return { all, any };
}

export type {
  BotsSetting,
  CiSetting,
  EffectiveCondition,
  EffectiveTriggerConditions,
  SizeBounds,
  SizeSetting,
  StoredConditionValue,
  StoredTriggerConditions,
  StoredTriggerConditionsReading,
  TriggerConditionSetting,
  TriggerConditionsBlock,
  TriggerConditionsIssue,
  TriggerConditionValues,
  TriggerConditionsSeed,
} from "./types";
export { ANY_KEY, CONFIG_KEYS, SIZE_KEYS } from "./schemas";
export {
  parseInstanceTriggerConditions,
  parseRepoTriggerConditions,
} from "./parse";
export { CiModes } from "./types";
export {
  formatTriggerConditions,
  listTriggerConditionSeeds,
  listUnreadableTriggerConditionKeys,
  readStoredTriggerConditions,
} from "./instance-setting";
