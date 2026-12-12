// The draft the page edits, read from and written to the stored block, and
// checked by the same parse the server's save runs.
import {
  ANY_KEY,
  CONFIG_KEYS,
  formatTriggerConditions,
  parseInstanceTriggerConditions,
  type SizeBounds,
  type SizeSetting,
  type TriggerConditionSetting,
  type TriggerConditionsIssue,
} from "generators/trigger-conditions";
import {
  TriggerConditionKinds,
  type ReviewBot,
  type BotVerdict,
  type StoredTriggerConditions,
  type TriggerConditionKind,
} from "types";

import {
  BOT_ORDER,
  EMPTY_DRAFT,
  INSTANCE_CONDITION_KINDS,
  MEASURE_ORDER,
} from "./consts";
import {
  ConditionPlacements,
  TriggerModes,
  type ConditionFaults,
  type ConditionPlacement,
  type ConditionValues,
  type InstanceConditionKind,
  type TriggerConditionsDraft,
  type TypedBound,
} from "./types";

const EVERY_PUSH_BLOCK = "off";
const ONLY_ON_GENERATE_BLOCK: StoredTriggerConditions = { never: "on" };

function isInstanceKind(
  kind: TriggerConditionKind,
): kind is InstanceConditionKind {
  return INSTANCE_CONDITION_KINDS.some((rowKind) => rowKind === kind);
}

function readSize(setting: SizeSetting): ConditionValues["size"] {
  return {
    ...EMPTY_DRAFT.values.size,
    ...setting,
  };
}

function readSettingValue(
  values: ConditionValues,
  setting: TriggerConditionSetting,
): ConditionValues {
  switch (setting.kind) {
    case TriggerConditionKinds.CI:
      return { ...values, ci: setting.value };
    case TriggerConditionKinds.BOTS:
      return { ...values, bots: setting.value };
    case TriggerConditionKinds.SIZE:
      return { ...values, size: readSize(setting.value) };
    case TriggerConditionKinds.LABELS:
    case TriggerConditionKinds.TITLE_KEYWORDS:
    case TriggerConditionKinds.BASE_BRANCHES:
      return {
        ...values,
        names: { ...values.names, [setting.kind]: setting.value },
      };
    default:
      return values;
  }
}

function placeSettings(
  draft: TriggerConditionsDraft,
  settings: readonly TriggerConditionSetting[],
  placement: ConditionPlacement,
): TriggerConditionsDraft {
  const placements = { ...draft.placements };
  let values = draft.values;
  for (const setting of settings) {
    if (isInstanceKind(setting.kind)) {
      placements[setting.kind] = placement;
      values = readSettingValue(values, setting);
    }
  }
  return { ...draft, placements, values };
}

/**
 * The stored block as the page edits it, or undefined when the save's check
 * refuses it. No block and `off` both brief every push; a block whose
 * conditions are all switched off does too.
 */
export function readStoredDraft(
  stored: StoredTriggerConditions | null,
): TriggerConditionsDraft | undefined {
  if (stored === null) {
    return { ...EMPTY_DRAFT, mode: TriggerModes.EVERY_PUSH };
  }
  const parsed = parseInstanceTriggerConditions(stored);
  if (!parsed.ok) {
    return undefined;
  }
  const block = parsed.value;
  if (block.off) {
    return { ...EMPTY_DRAFT, mode: TriggerModes.EVERY_PUSH };
  }
  const holdsNever = block.all.some(
    (setting) => setting.kind === TriggerConditionKinds.NEVER,
  );
  if (holdsNever) {
    return { ...EMPTY_DRAFT, mode: TriggerModes.ONLY_ON_GENERATE };
  }
  if (block.all.length + block.any.length === 0) {
    return { ...EMPTY_DRAFT, mode: TriggerModes.EVERY_PUSH };
  }
  const required = placeSettings(
    EMPTY_DRAFT,
    block.all,
    ConditionPlacements.REQUIRED,
  );
  return placeSettings(required, block.any, ConditionPlacements.ANY_GROUP);
}

function writeBounds(bounds: SizeBounds): SizeBounds | undefined {
  const written: { min?: number; max?: number } = {};
  if (bounds.min !== undefined) {
    written.min = bounds.min;
  }
  if (bounds.max !== undefined) {
    written.max = bounds.max;
  }
  return Object.keys(written).length === 0 ? undefined : written;
}

function writeSize(size: ConditionValues["size"]): SizeSetting {
  const entries = MEASURE_ORDER.flatMap((measure) => {
    const bounds = writeBounds(size[measure]);
    return bounds === undefined ? [] : [[measure, bounds] as const];
  });
  return Object.fromEntries(entries);
}

function writeBots(
  bots: ConditionValues["bots"],
): Partial<Record<ReviewBot, BotVerdict>> {
  const entries = BOT_ORDER.flatMap((bot) => {
    const verdict = bots[bot];
    return verdict === undefined ? [] : [[bot, verdict] as const];
  });
  return Object.fromEntries(entries);
}

function writeSetting(
  kind: InstanceConditionKind,
  values: ConditionValues,
): TriggerConditionSetting {
  switch (kind) {
    case TriggerConditionKinds.READY_FOR_REVIEW:
    case TriggerConditionKinds.REVIEW_REQUESTED:
      return { kind, value: true };
    case TriggerConditionKinds.CI:
      return { kind, value: values.ci };
    case TriggerConditionKinds.BOTS:
      return { kind, value: writeBots(values.bots) };
    case TriggerConditionKinds.SIZE:
      return { kind, value: writeSize(values.size) };
    default:
      return { kind, value: values.names[kind] };
  }
}

function writePlaced(
  draft: TriggerConditionsDraft,
  placement: ConditionPlacement,
): TriggerConditionSetting[] {
  return INSTANCE_CONDITION_KINDS.filter(
    (kind) => draft.placements[kind] === placement,
  ).map((kind) => writeSetting(kind, draft.values));
}

/** The draft as the block the save sends: rows that are off are left out, and their values with them. */
export function writeStoredBlock(
  draft: TriggerConditionsDraft,
): StoredTriggerConditions {
  if (draft.mode === TriggerModes.EVERY_PUSH) {
    return EVERY_PUSH_BLOCK;
  }
  if (draft.mode === TriggerModes.ONLY_ON_GENERATE) {
    return ONLY_ON_GENERATE_BLOCK;
  }
  return formatTriggerConditions({
    off: false,
    all: writePlaced(draft, ConditionPlacements.REQUIRED),
    any: writePlaced(draft, ConditionPlacements.ANY_GROUP),
    dropped: [],
  });
}

/** Whether two drafts save the same block, whatever an off row still holds. */
export function isSameBlock(
  left: TriggerConditionsDraft,
  right: TriggerConditionsDraft,
): boolean {
  const leftBlock = JSON.stringify(writeStoredBlock(left));
  return leftBlock === JSON.stringify(writeStoredBlock(right));
}

function isConfigKey(key: string): key is keyof typeof CONFIG_KEYS {
  return Object.hasOwn(CONFIG_KEYS, key);
}

function findIssueKind(
  issue: TriggerConditionsIssue,
): InstanceConditionKind | undefined {
  const key = issue.path.find((segment) => segment !== ANY_KEY);
  if (key === undefined || !isConfigKey(key)) {
    return undefined;
  }
  const kind = CONFIG_KEYS[key];
  return isInstanceKind(kind) ? kind : undefined;
}

const NO_FAULTS: ConditionFaults = {
  empty: false,
  anyGroup: false,
  kinds: new Set(),
};

const WHOLE_NUMBER = /^\d+$/;

/** A size field's text as a bound: empty is no bound, a whole number is one, anything else is refused. */
export function readBound(text: string): TypedBound {
  const typed = text.trim();
  if (typed === "") {
    return { ok: true, bound: undefined };
  }
  if (!WHOLE_NUMBER.test(typed)) {
    return { ok: false };
  }
  return { ok: true, bound: Number(typed) };
}

/** Whether any size field holds text the save would refuse. */
export function holdsRefusedBound(
  sizeText: ConditionValues["sizeText"],
): boolean {
  return Object.values(sizeText).some((text) => !readBound(text).ok);
}

/** Whether a size the save would send still holds a field whose text is not a whole number. */
export function holdsRefusedSize(draft: TriggerConditionsDraft): boolean {
  const sizeSent =
    draft.mode === TriggerModes.CONDITIONS &&
    draft.placements[TriggerConditionKinds.SIZE] !== ConditionPlacements.OFF;
  return sizeSent && holdsRefusedBound(draft.values.sizeText);
}

/** Where the save's own check would refuse the draft, so the page marks it before the server does. */
export function findConditionFaults(
  draft: TriggerConditionsDraft,
): ConditionFaults {
  const parsed = parseInstanceTriggerConditions(writeStoredBlock(draft));
  const refusedSize = holdsRefusedSize(draft);
  const saves = parsed.ok && !refusedSize;
  if (saves) {
    return NO_FAULTS;
  }
  const kinds = new Set<InstanceConditionKind>();
  if (refusedSize) {
    kinds.add(TriggerConditionKinds.SIZE);
  }
  let empty = false;
  let anyGroup = false;
  for (const issue of parsed.ok ? [] : parsed.error) {
    const kind = findIssueKind(issue);
    if (kind !== undefined) {
      kinds.add(kind);
    } else if (issue.path.length === 0) {
      empty = true;
    } else {
      anyGroup = true;
    }
  }
  return { empty, anyGroup, kinds };
}

/** Whether the draft holds any fault the save would refuse. */
export function hasFaults(faults: ConditionFaults): boolean {
  return faults.empty || faults.anyGroup || faults.kinds.size > 0;
}
