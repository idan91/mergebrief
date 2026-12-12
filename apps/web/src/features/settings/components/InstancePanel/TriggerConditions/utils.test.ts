import { ReviewBots, BotVerdicts, TriggerConditionKinds } from "types";
import { describe, expect, it } from "vitest";

import { EMPTY_DRAFT } from "./consts";
import { ConditionPlacements, TriggerModes } from "./types";
import { chooseMode, editValues, placeCondition } from "./utils";

describe("placeCondition", () => {
  it("switches conditions back on when a row is set", () => {
    const everyPush = chooseMode(EMPTY_DRAFT, TriggerModes.EVERY_PUSH);

    const placed = placeCondition(
      everyPush,
      TriggerConditionKinds.CI,
      ConditionPlacements.ANY_GROUP,
    );

    expect(placed.mode).toBe(TriggerModes.CONDITIONS);
    expect(placed.placements[TriggerConditionKinds.CI]).toBe(
      ConditionPlacements.ANY_GROUP,
    );
  });

  it("keeps the mode when a row is switched off", () => {
    const onGenerate = chooseMode(EMPTY_DRAFT, TriggerModes.ONLY_ON_GENERATE);

    const placed = placeCondition(
      onGenerate,
      TriggerConditionKinds.CI,
      ConditionPlacements.OFF,
    );

    expect(placed.mode).toBe(TriggerModes.ONLY_ON_GENERATE);
  });
});

describe("chooseMode", () => {
  it("keeps the rows as they are", () => {
    const placed = placeCondition(
      EMPTY_DRAFT,
      TriggerConditionKinds.LABELS,
      ConditionPlacements.REQUIRED,
    );

    const everyPush = chooseMode(placed, TriggerModes.EVERY_PUSH);

    expect(everyPush.placements).toEqual(placed.placements);
  });
});

describe("editValues", () => {
  it("replaces only the values it is given", () => {
    const bots = { [ReviewBots.GREPTILE]: BotVerdicts.FINISHED };

    const edited = editValues(EMPTY_DRAFT, { bots });

    expect(edited.values.bots).toEqual(bots);
    expect(edited.values.ci).toBe(EMPTY_DRAFT.values.ci);
  });
});
