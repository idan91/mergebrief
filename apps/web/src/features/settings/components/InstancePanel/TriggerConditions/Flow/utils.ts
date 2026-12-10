import {
  TriggerConditionsTryOutcomes,
  type TriggerConditionsTryOutcome,
} from "contract";

import type { UnknownValue } from "@web/utils/open-enum/types";
import {
  ConditionPlacements,
  TriggerModes,
  type ConditionPlacement,
  type ConditionRowView,
  type InstanceConditionKind,
  type TriggerMode,
} from "../types";
import {
  FlowEnds,
  FlowNodeStates,
  type FlowEnd,
  type FlowLayout,
  type FlowNodeState,
} from "./types";

function isPlaced(row: ConditionRowView): boolean {
  return row.placement !== ConditionPlacements.OFF;
}

function pickPlaced(
  rows: readonly ConditionRowView[],
  placement: ConditionPlacement,
): ConditionRowView[] {
  return rows.filter((row) => row.placement === placement);
}

/** The rows as the flow draws them: on the path while conditions are in force, kept beside it while they are not. */
export function arrangeFlow(
  rows: readonly ConditionRowView[],
  mode: TriggerMode,
): FlowLayout {
  const unplaced = rows.filter((row) => !isPlaced(row));
  if (mode !== TriggerModes.CONDITIONS) {
    const kept = rows.filter(isPlaced);
    return {
      required: [],
      oneOf: [],
      kept,
      unplaced,
      order: kept.map((row) => row.kind),
    };
  }
  const required = pickPlaced(rows, ConditionPlacements.REQUIRED);
  const oneOf = pickPlaced(rows, ConditionPlacements.ANY_GROUP);
  const order = [...required, ...oneOf].map((row) => row.kind);
  return { required, oneOf, kept: [], unplaced, order };
}

/** The end of the path: what a push to the pull request tried would get, or a brief at rest. */
export function findFlowEnd(
  outcome: TriggerConditionsTryOutcome | UnknownValue | undefined,
): FlowEnd {
  if (outcome === TriggerConditionsTryOutcomes.MET) {
    return FlowEnds.BRIEFED;
  }
  if (outcome === TriggerConditionsTryOutcomes.HELD) {
    return FlowEnds.HELD;
  }
  return FlowEnds.REST;
}

/** The node that takes focus once one is removed: the next on the path, else the one before; none when it was the last. */
export function pickFocusAfterRemoval(
  order: readonly InstanceConditionKind[],
  removed: InstanceConditionKind,
): InstanceConditionKind | undefined {
  const index = order.indexOf(removed);
  if (index === -1) {
    return undefined;
  }
  return order[index + 1] ?? order[index - 1];
}

/** The condition an add control's choice names, while it is still Off. */
export function findUnplacedKind(
  unplaced: readonly ConditionRowView[],
  value: string,
): InstanceConditionKind | undefined {
  return unplaced.find((row) => row.kind === value)?.kind;
}

/** A node's state: a fault first, since a draft that holds one cannot be tried; then its mark; none at rest. */
export function readNodeState(
  row: ConditionRowView,
): FlowNodeState | undefined {
  if (row.fault !== undefined) {
    return FlowNodeStates.FAULT;
  }
  if (row.mark === undefined) {
    return undefined;
  }
  return row.mark.met ? FlowNodeStates.MET : FlowNodeStates.HELD;
}
