// The instance's trigger conditions as an Instance setting: the block in the
// file's own shape, read back through the check a save runs, so the stored
// value, the file and the save body share one parser.
import {
  InstanceConfigKeys,
  TriggerConditionKinds,
  type StoredConditionValue,
  type StoredTriggerConditions,
  type TriggerConditionKind,
} from "types";

import { parseInstanceTriggerConditions } from "./parse";
import { ANY_KEY, CONFIG_KEYS, SIZE_KEYS } from "./schemas";
import {
  CiModes,
  type NameListSetting,
  type StoredTriggerConditionsReading,
  type TriggerConditionSetting,
  type TriggerConditionsBlock,
  type TriggerConditionsSeed,
} from "./types";

const OFF = "off";
const ON = "on";
const CI_REQUIRED = "required";
const SETTING_KEY = InstanceConfigKeys.TRIGGER_CONDITIONS;

const YAML_KEYS: ReadonlyMap<TriggerConditionKind, string> = new Map(
  Object.entries(CONFIG_KEYS).map(([yamlKey, kind]) => [kind, yamlKey]),
);

function readYamlKey(kind: TriggerConditionKind): string {
  return YAML_KEYS.get(kind) ?? kind;
}

/**
 * An include list alone is written as a plain list, the one form a release
 * without exclude lists reads.
 */
export function formatNameListSetting({
  include,
  exclude,
}: NameListSetting): StoredConditionValue {
  if (exclude.length === 0) {
    return [...include];
  }
  if (include.length === 0) {
    return { exclude: [...exclude] };
  }
  return { include: [...include], exclude: [...exclude] };
}

function formatSettingValue(
  setting: TriggerConditionSetting,
): StoredConditionValue {
  switch (setting.kind) {
    case TriggerConditionKinds.READY_FOR_REVIEW:
    case TriggerConditionKinds.NEVER:
    case TriggerConditionKinds.REVIEW_REQUESTED:
      return ON;
    case TriggerConditionKinds.SIZE: {
      const entries = Object.entries(SIZE_KEYS).flatMap(([key, measure]) => {
        const bounds = setting.value[measure];
        return bounds === undefined ? [] : [[key, { ...bounds }] as const];
      });
      return Object.fromEntries(entries);
    }
    case TriggerConditionKinds.BOTS:
      return { ...setting.value };
    case TriggerConditionKinds.CI:
      if (setting.value.mode === CiModes.REQUIRED) {
        return CI_REQUIRED;
      }
      return { checks: [...setting.value.checks] };
    default:
      return formatNameListSetting(setting.value);
  }
}

function formatSettings(
  settings: readonly TriggerConditionSetting[],
): Record<string, StoredConditionValue> {
  const entries = settings.map((setting) => [
    readYamlKey(setting.kind),
    formatSettingValue(setting),
  ]);
  return Object.fromEntries(entries);
}

/** A parsed block written back as the file writes it, `on` for every switch. */
export function formatTriggerConditions(
  block: TriggerConditionsBlock,
): StoredTriggerConditions {
  if (block.off) {
    return OFF;
  }
  const stored: Record<string, StoredConditionValue> = formatSettings(
    block.all,
  );
  for (const kind of block.dropped) {
    stored[readYamlKey(kind)] = OFF;
  }
  if (block.any.length > 0) {
    stored[ANY_KEY] = formatSettings(block.any);
  }
  return stored;
}

/** What the first boot copies: the file's block, or null when it sets none, so the file is read for it once. */
export function listTriggerConditionSeeds(
  file: TriggerConditionsBlock | undefined,
): readonly TriggerConditionsSeed[] {
  const value = file === undefined ? null : formatTriggerConditions(file);
  return [[SETTING_KEY, value]];
}

/**
 * The stored block, parsed by the check a save runs. No row and a null row
 * read as no conditions; a value the check refuses reads as unreadable,
 * which holds every push rather than lifting the guard.
 */
export function readStoredTriggerConditions(
  settings: ReadonlyMap<string, unknown>,
): StoredTriggerConditionsReading {
  const stored = settings.get(SETTING_KEY);
  if (stored === undefined || stored === null) {
    return { unreadable: false };
  }
  const parsed = parseInstanceTriggerConditions(stored);
  if (!parsed.ok) {
    return { unreadable: true };
  }
  return { unreadable: false, block: parsed.value };
}
