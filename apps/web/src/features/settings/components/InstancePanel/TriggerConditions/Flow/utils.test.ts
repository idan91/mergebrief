import { TriggerConditionsTryOutcomes } from "contract";
import { TriggerConditionKinds } from "types";
import { describe, expect, it } from "vitest";

import { UnknownValues } from "@web/utils/open-enum/types";
import { INSTANCE_CONDITION_KINDS } from "../consts";
import {
  ConditionPlacements,
  TriggerModes,
  type ConditionPlacement,
  type ConditionRowView,
  type InstanceConditionKind,
} from "../types";
import { FlowEnds, FlowNodeStates } from "./types";
import {
  arrangeFlow,
  findFlowEnd,
  findUnplacedKind,
  pickFocusAfterRemoval,
  readNodeState,
} from "./utils";

function makeRows(
  placed: Partial<Record<InstanceConditionKind, ConditionPlacement>>,
): ConditionRowView[] {
  return INSTANCE_CONDITION_KINDS.map((kind) => ({
    kind,
    name: kind,
    line: kind,
    fault: undefined,
    placement: placed[kind] ?? ConditionPlacements.OFF,
    takesValue: true,
    mark: undefined,
  }));
}

const PLACED = {
  [TriggerConditionKinds.SIZE]: ConditionPlacements.REQUIRED,
  [TriggerConditionKinds.LABELS]: ConditionPlacements.ANY_GROUP,
  [TriggerConditionKinds.READY_FOR_REVIEW]: ConditionPlacements.REQUIRED,
  [TriggerConditionKinds.CI]: ConditionPlacements.ANY_GROUP,
};

describe("arrangeFlow", () => {
  it("puts Required, then One of, each in the list's order", () => {
    const layout = arrangeFlow(makeRows(PLACED), TriggerModes.CONDITIONS);

    expect(layout.required.map((row) => row.kind)).toEqual([
      TriggerConditionKinds.READY_FOR_REVIEW,
      TriggerConditionKinds.SIZE,
    ]);
    expect(layout.oneOf.map((row) => row.kind)).toEqual([
      TriggerConditionKinds.CI,
      TriggerConditionKinds.LABELS,
    ]);
    expect(layout.order).toEqual([
      TriggerConditionKinds.READY_FOR_REVIEW,
      TriggerConditionKinds.SIZE,
      TriggerConditionKinds.CI,
      TriggerConditionKinds.LABELS,
    ]);
    expect(layout.kept).toEqual([]);
    expect(layout.unplaced).toHaveLength(4);
  });

  it("keeps the conditions off the path while Every push is chosen", () => {
    const layout = arrangeFlow(makeRows(PLACED), TriggerModes.EVERY_PUSH);

    expect(layout.required).toEqual([]);
    expect(layout.oneOf).toEqual([]);
    expect(layout.kept.map((row) => row.kind)).toEqual([
      TriggerConditionKinds.READY_FOR_REVIEW,
      TriggerConditionKinds.CI,
      TriggerConditionKinds.LABELS,
      TriggerConditionKinds.SIZE,
    ]);
  });
});

describe("findFlowEnd", () => {
  it.each([
    [TriggerConditionsTryOutcomes.MET, FlowEnds.BRIEFED],
    [TriggerConditionsTryOutcomes.HELD, FlowEnds.HELD],
    [UnknownValues.UNKNOWN, FlowEnds.REST],
    [undefined, FlowEnds.REST],
  ])("reads %s as %s", (outcome, end) => {
    expect(findFlowEnd(outcome)).toBe(end);
  });
});

describe("pickFocusAfterRemoval", () => {
  const order = [
    TriggerConditionKinds.READY_FOR_REVIEW,
    TriggerConditionKinds.CI,
    TriggerConditionKinds.LABELS,
  ];

  it("moves to the next node, else the one before", () => {
    expect(pickFocusAfterRemoval(order, TriggerConditionKinds.CI)).toBe(
      TriggerConditionKinds.LABELS,
    );
    expect(pickFocusAfterRemoval(order, TriggerConditionKinds.LABELS)).toBe(
      TriggerConditionKinds.CI,
    );
  });

  it("names no node once the last is gone", () => {
    expect(
      pickFocusAfterRemoval(
        [TriggerConditionKinds.CI],
        TriggerConditionKinds.CI,
      ),
    ).toBe(undefined);
  });
});

describe("findUnplacedKind", () => {
  it("names a condition still Off and nothing else", () => {
    const unplaced = arrangeFlow(
      makeRows(PLACED),
      TriggerModes.CONDITIONS,
    ).unplaced;

    expect(findUnplacedKind(unplaced, TriggerConditionKinds.BOTS)).toBe(
      TriggerConditionKinds.BOTS,
    );
    expect(findUnplacedKind(unplaced, TriggerConditionKinds.CI)).toBe(
      undefined,
    );
  });
});

describe("readNodeState", () => {
  const [row] = makeRows({});
  const mark = { met: true, label: "Met on #12", line: undefined };

  it("puts a fault before a mark, and a mark before rest", () => {
    if (row === undefined) {
      throw new Error("no row");
    }
    expect(readNodeState({ ...row, fault: "Add a label.", mark })).toBe(
      FlowNodeStates.FAULT,
    );
    expect(readNodeState({ ...row, mark })).toBe(FlowNodeStates.MET);
    expect(readNodeState({ ...row, mark: { ...mark, met: false } })).toBe(
      FlowNodeStates.HELD,
    );
    expect(readNodeState(row)).toBe(undefined);
  });
});
