import type { ValueOf } from "types";

import type { ConditionRowView, InstanceConditionKind } from "../types";

/** What the end of the path reads: a brief at rest, or what a push to the pull request tried would get. */
export const FlowEnds = {
  REST: "rest",
  BRIEFED: "briefed",
  HELD: "held",
} as const;
export type FlowEnd = ValueOf<typeof FlowEnds>;

/** How a node reads: a fault the save would refuse, or its mark for the pull request tried. */
export const FlowNodeStates = {
  FAULT: "fault",
  MET: "met",
  HELD: "held",
} as const;
export type FlowNodeState = ValueOf<typeof FlowNodeStates>;

/** The rows as the flow places them. */
export interface FlowLayout {
  /** The path's Required conditions, in the list's order; none while the mode puts no condition in force. */
  readonly required: readonly ConditionRowView[];
  /** The path's One of conditions, stacked in the fork; none while the mode puts no condition in force. */
  readonly oneOf: readonly ConditionRowView[];
  /** The conditions set under Every push or Only on Generate: on the page until a save removes them. */
  readonly kept: readonly ConditionRowView[];
  /** The conditions still Off, which an add control offers. */
  readonly unplaced: readonly ConditionRowView[];
  /** Every node in the order a keyboard reaches it. */
  readonly order: readonly InstanceConditionKind[];
}
