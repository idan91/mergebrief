import {
  ANY_KEY,
  CiModes,
  CONFIG_KEYS,
  formatNameListSetting,
  SIZE_KEYS,
  type SizeSetting,
  type TriggerConditionSetting,
  type TriggerConditionsBlock,
} from "generators/trigger-conditions";
import type { InstanceConfigKeyView } from "contract";
import {
  InstanceConfigKeys,
  TriggerConditionKinds,
  type TriggerConditionKind,
} from "types";
import {
  describeMovedKey,
  renderFlow,
  toList,
  toOptional,
  toScalar,
  type KeyContext,
} from "./values";

const OFF = "off";

const CI_REQUIRED = "required";

const YAML_KEYS: ReadonlyMap<TriggerConditionKind, string> = new Map(
  Object.entries(CONFIG_KEYS).map(([yamlKey, kind]) => [kind, yamlKey]),
);
function renderSize(size: SizeSetting): string {
  const entries = Object.entries(SIZE_KEYS).flatMap(([yamlKey, measure]) => {
    const bounds = size[measure];
    return bounds === undefined ? [] : [[yamlKey, bounds] as const];
  });
  return renderFlow(Object.fromEntries(entries));
}

/** A setting's value as the file spells it, not as it parses. */
function renderSettingValue(setting: TriggerConditionSetting): string {
  switch (setting.kind) {
    case TriggerConditionKinds.SIZE:
      return renderSize(setting.value);
    case TriggerConditionKinds.CI:
      return setting.value.mode === CiModes.REQUIRED
        ? CI_REQUIRED
        : renderFlow({ checks: setting.value.checks });
    case TriggerConditionKinds.PATHS:
    case TriggerConditionKinds.LABELS:
    case TriggerConditionKinds.TITLE_KEYWORDS:
    case TriggerConditionKinds.BASE_BRANCHES:
      return renderFlow(formatNameListSetting(setting.value));
    default:
      return renderFlow(setting.value);
  }
}

function readYamlKey(kind: TriggerConditionKind): string {
  return YAML_KEYS.get(kind) ?? kind;
}

function renderSetting(
  setting: TriggerConditionSetting,
  prefix: string,
): string {
  return `${prefix}${readYamlKey(setting.kind)}: ${renderSettingValue(setting)}`;
}

/**
 * The block as the lines an Operator would write in the file: every
 * condition that must pass, each one of which is enough under `any.`, then
 * each kind the file switches off.
 */
export function renderTriggerConditionLines(
  block: TriggerConditionsBlock,
): readonly string[] {
  if (block.off) {
    return [OFF];
  }
  return [
    ...block.all.map((setting) => renderSetting(setting, "")),
    ...block.any.map((setting) => renderSetting(setting, `${ANY_KEY}.`)),
    ...block.dropped.map((kind) => `${readYamlKey(kind)}: ${OFF}`),
  ];
}

/** Trigger conditions: the instance's conditions and how long a draft push waits. */
export function describeTriggerKeys(
  context: KeyContext,
  triggerConditions: TriggerConditionsBlock | undefined,
  debounceSeconds: number | null,
): readonly InstanceConfigKeyView[] {
  const lines = toOptional(triggerConditions, (block) =>
    toList(renderTriggerConditionLines(block)),
  );
  return [
    describeMovedKey(
      context,
      InstanceConfigKeys.TRIGGER_CONDITIONS,
      "triggerConditions",
      lines,
    ),
    describeMovedKey(
      context,
      InstanceConfigKeys.DRAFT_DEBOUNCE,
      "drafts.debounceSeconds",
      toOptional(debounceSeconds ?? undefined, toScalar),
    ),
  ];
}
