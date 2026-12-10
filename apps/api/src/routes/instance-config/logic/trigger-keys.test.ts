import { SizeMeasures, TriggerConditionKinds } from "types/trigger-conditions";
import { CiModes } from "generators/trigger-conditions";
import { describe, expect, it } from "vitest";
import { renderTriggerConditionLines } from "./trigger-keys";

describe("renderTriggerConditionLines", () => {
  it("writes each condition back as its file key and a flow value", () => {
    const lines = renderTriggerConditionLines({
      off: false,
      all: [
        { kind: TriggerConditionKinds.READY_FOR_REVIEW, value: true },
        {
          kind: TriggerConditionKinds.SIZE,
          value: { [SizeMeasures.CHANGED_LINES]: { max: 1500 } },
        },
      ],
      any: [
        { kind: TriggerConditionKinds.LABELS, value: ["needs-brief"] },
        {
          kind: TriggerConditionKinds.CI,
          value: { mode: CiModes.NAMED, checks: ["build", "test"] },
        },
      ],
      dropped: [TriggerConditionKinds.BOTS],
    });

    expect(lines).toEqual([
      "readyForReview: on",
      "size: { changedLines: { max: 1500 } }",
      "any.labels: [needs-brief]",
      "any.ci: { checks: [build, test] }",
      "bots: off",
    ]);
  });

  it("writes a block switched off as one line", () => {
    expect(renderTriggerConditionLines({ off: true })).toEqual(["off"]);
  });
});
