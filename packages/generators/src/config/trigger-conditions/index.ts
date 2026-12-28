import {
  TriggerConditionKinds,
  TriggerConditionSetters,
  type TriggerConditionKind,
  type TriggerConditionSetter,
} from "types";

import type {
  EffectiveCondition,
  EffectiveTriggerConditions,
  StoredTriggerConditionsReading,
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

/** One instance condition that never passes: the hold an unreadable stored block puts on every push. */
const HOLD_EVERY_PUSH: EffectiveTriggerConditions = {
  all: [
    {
      setting: { kind: TriggerConditionKinds.NEVER, value: true },
      setBy: TriggerConditionSetters.INSTANCE,
    },
  ],
  any: [],
};

/**
 * The conditions a push meets under the stored block. A block that does not
 * parse holds every push whatever the repo sets, since reading it as none
 * would send every push to a paid run.
 */
export function resolveStoredTriggerConditions(
  stored: StoredTriggerConditionsReading | undefined,
  repo: TriggerConditionsBlock | undefined,
): EffectiveTriggerConditions {
  if (stored?.unreadable === true) {
    return HOLD_EVERY_PUSH;
  }
  return resolveEffectiveTriggerConditions(stored?.block, repo);
}

export type {
  BotsSetting,
  CiSetting,
  EffectiveCondition,
  EffectiveTriggerConditions,
  NameListSetting,
  ReadableTriggerConditions,
  SizeBounds,
  SizeSetting,
  StoredTriggerConditionsReading,
  TriggerConditionSetting,
  TriggerConditionsBlock,
  TriggerConditionsIssue,
  TriggerConditionValues,
  TriggerConditionsSeed,
  UnreadableTriggerConditions,
} from "./types";
export {
  ANY_KEY,
  CONFIG_KEYS,
  MAX_LISTED_NAMES,
  MAX_NAME_CHARS,
  SIZE_KEYS,
} from "./schemas";
export {
  parseInstanceTriggerConditions,
  parseRepoTriggerConditions,
} from "./parse";
export { CiModes } from "./types";
export {
  formatNameListSetting,
  formatTriggerConditions,
  listTriggerConditionSeeds,
  readStoredTriggerConditions,
} from "./instance-setting";
