import type { TriggerConditionsView } from "contract";
import type { TFunction } from "i18next";

import type { ParsedDraft, ValueReading } from "../value-save/types";
import { TriggerConditionKinds } from "types";

import {
  INSTANCE_CONDITION_KINDS,
  KIND_ABOUT_KEYS,
  KIND_FAULT_KEYS,
  KIND_NAME_KEYS,
  MODE_NAME_KEYS,
  SIZE_TEXT_FAULT_KEY,
} from "./consts";
import { describeRowValue } from "./read-back";
import { holdsRefusedSize, isSameBlock, readStoredDraft } from "./stored-block";
import {
  ConditionPlacements,
  TriggerModes,
  type ConditionFaults,
  type ConditionPlacement,
  type ConditionRowView,
  type ConditionValues,
  type InstanceConditionKind,
  type SavedConditions,
  type TrialMark,
  type TriggerConditionsDraft,
  type TriggerMode,
} from "./types";

/** The draft under another mode; its rows stay on the page until a save removes them. */
export function chooseMode(
  draft: TriggerConditionsDraft,
  mode: TriggerMode,
): TriggerConditionsDraft {
  return { ...draft, mode };
}

/** The draft with one row moved; setting a row switches conditions back on. */
export function placeCondition(
  draft: TriggerConditionsDraft,
  kind: InstanceConditionKind,
  placement: ConditionPlacement,
): TriggerConditionsDraft {
  const placements = { ...draft.placements, [kind]: placement };
  const setsRow = placement !== ConditionPlacements.OFF;
  const mode = setsRow ? TriggerModes.CONDITIONS : draft.mode;
  return { ...draft, mode, placements };
}

/** The draft with some of the rows' values replaced. */
export function editValues(
  draft: TriggerConditionsDraft,
  values: Partial<ConditionValues>,
): TriggerConditionsDraft {
  return { ...draft, values: { ...draft.values, ...values } };
}

/** The read as the page holds it: the saved draft, or none where the stored block cannot be read. */
export function readSavedConditions(
  view: TriggerConditionsView,
): ValueReading<SavedConditions> {
  const value = view.unreadable ? undefined : readStoredDraft(view.value);
  return { value, revision: view.revision };
}

/** A draft whose size text is refused has no block to save; any other fault is marked on the page and keeps Save off. */
export function parseConditionsDraft(
  draft: TriggerConditionsDraft,
): ParsedDraft<SavedConditions> {
  return holdsRefusedSize(draft) ? { ok: false } : { ok: true, value: draft };
}

/** Whether two readings save the same block; an unreadable block matches only another. */
export function isSameConditions(
  one: SavedConditions,
  other: SavedConditions,
): boolean {
  if (one === undefined || other === undefined) {
    return one === other;
  }
  return isSameBlock(one, other);
}

/** A block in a few words, for a stale refusal's two choices. */
export function describeConditionsBriefly(
  t: TFunction,
  conditions: SavedConditions,
): string {
  if (conditions === undefined) {
    return t("instance.triggerConditions.short.unreadable");
  }
  if (conditions.mode !== TriggerModes.CONDITIONS) {
    return t(MODE_NAME_KEYS[conditions.mode]);
  }
  const count = INSTANCE_CONDITION_KINDS.filter(
    (kind) => conditions.placements[kind] !== ConditionPlacements.OFF,
  ).length;
  return t("instance.triggerConditions.short.conditions", { count });
}

const VALUELESS_KINDS: ReadonlySet<InstanceConditionKind> = new Set([
  TriggerConditionKinds.READY_FOR_REVIEW,
  TriggerConditionKinds.REVIEW_REQUESTED,
]);

/** The eight rows in order, each with the line it shows, the fault it holds and its mark for the pull request last tried. */
export function listConditionRows(
  t: TFunction,
  draft: TriggerConditionsDraft,
  faults: ConditionFaults | undefined,
  marks?: ReadonlyMap<InstanceConditionKind, TrialMark>,
): ConditionRowView[] {
  const refusedSize = holdsRefusedSize(draft);
  return INSTANCE_CONDITION_KINDS.map((kind) => {
    const placement = draft.placements[kind];
    const value = describeRowValue(t, kind, draft.values);
    const off = placement === ConditionPlacements.OFF;
    const line = off || value === undefined ? t(KIND_ABOUT_KEYS[kind]) : value;
    const refusedText = refusedSize && kind === TriggerConditionKinds.SIZE;
    const faultKey = refusedText ? SIZE_TEXT_FAULT_KEY : KIND_FAULT_KEYS[kind];
    const fault = faults?.kinds.has(kind) === true ? t(faultKey) : undefined;
    return {
      kind,
      name: t(KIND_NAME_KEYS[kind]),
      line,
      fault,
      placement,
      takesValue: !VALUELESS_KINDS.has(kind),
      mark: marks?.get(kind),
    };
  });
}
