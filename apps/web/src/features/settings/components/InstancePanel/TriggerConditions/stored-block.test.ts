import { CiModes } from "generators/trigger-conditions";
import {
  BotVerdicts,
  ReviewBots,
  SizeMeasures,
  TriggerConditionKinds,
} from "types";
import { describe, expect, it } from "vitest";

import { EMPTY_DRAFT } from "./consts";
import {
  findConditionFaults,
  hasFaults,
  isSameBlock,
  readBound,
  readStoredDraft,
  writeStoredBlock,
} from "./stored-block";
import { ConditionPlacements, TriggerModes } from "./types";
import { editValues, placeCondition } from "./utils";

const STORED_BLOCK = {
  readyForReview: "on",
  ci: { checks: ["build", "test"] },
  any: {
    labels: ["needs-brief"],
    size: { changedLines: { max: 400 } },
  },
};

describe("readStoredDraft", () => {
  it("reads required rows, One of rows and their values", () => {
    const draft = readStoredDraft(STORED_BLOCK);

    expect(draft?.mode).toBe(TriggerModes.CONDITIONS);
    expect(draft?.placements).toMatchObject({
      [TriggerConditionKinds.READY_FOR_REVIEW]: ConditionPlacements.REQUIRED,
      [TriggerConditionKinds.CI]: ConditionPlacements.REQUIRED,
      [TriggerConditionKinds.LABELS]: ConditionPlacements.ANY_GROUP,
      [TriggerConditionKinds.SIZE]: ConditionPlacements.ANY_GROUP,
      [TriggerConditionKinds.BOTS]: ConditionPlacements.OFF,
    });
    expect(draft?.values.ci).toEqual({
      mode: CiModes.NAMED,
      checks: ["build", "test"],
    });
    expect(draft?.values.names[TriggerConditionKinds.LABELS]).toEqual({
      include: ["needs-brief"],
      exclude: [],
    });
    expect(draft?.values.size[SizeMeasures.CHANGED_LINES]).toEqual({
      max: 400,
    });
    expect(draft?.values.size[SizeMeasures.ADDITIONS]).toEqual({});
  });

  it("reads no block, off and switched-off rows alone as every push", () => {
    expect(readStoredDraft(null)?.mode).toBe(TriggerModes.EVERY_PUSH);
    expect(readStoredDraft("off")?.mode).toBe(TriggerModes.EVERY_PUSH);
    expect(readStoredDraft({ ci: "off" })?.mode).toBe(TriggerModes.EVERY_PUSH);
  });

  it("reads never on as Only on Generate", () => {
    const draft = readStoredDraft({ never: "on" });

    expect(draft?.mode).toBe(TriggerModes.ONLY_ON_GENERATE);
    expect(draft?.placements).toEqual(EMPTY_DRAFT.placements);
  });

  it("reads a block the save's check refuses as unreadable", () => {
    expect(readStoredDraft({ paths: ["src/**"] })).toBeUndefined();
    expect(readStoredDraft({ bots: { claude: "approved" } })).toBeUndefined();
  });
});

describe("writeStoredBlock", () => {
  it("writes back the block it read", () => {
    const draft = readStoredDraft(STORED_BLOCK);

    expect(draft && writeStoredBlock(draft)).toEqual(STORED_BLOCK);
  });

  it("writes back a row that holds an exclude list", () => {
    const stored = {
      labels: { include: ["needs-brief"], exclude: ["wip"] },
      baseBranches: { exclude: ["release"] },
    };
    const draft = readStoredDraft(stored);

    expect(draft && writeStoredBlock(draft)).toEqual(stored);
  });

  it("writes every push as off and Only on Generate as never on", () => {
    const everyPush = { ...EMPTY_DRAFT, mode: TriggerModes.EVERY_PUSH };
    const onGenerate = { ...EMPTY_DRAFT, mode: TriggerModes.ONLY_ON_GENERATE };

    expect(writeStoredBlock(everyPush)).toBe("off");
    expect(writeStoredBlock(onGenerate)).toEqual({ never: "on" });
  });

  it("leaves out off rows, their values and empty size bounds", () => {
    const withBots = editValues(EMPTY_DRAFT, {
      bots: { [ReviewBots.COPILOT]: BotVerdicts.FINISHED },
      size: {
        ...EMPTY_DRAFT.values.size,
        [SizeMeasures.ADDITIONS]: { min: 10 },
      },
    });
    const draft = placeCondition(
      withBots,
      TriggerConditionKinds.SIZE,
      ConditionPlacements.REQUIRED,
    );

    expect(writeStoredBlock(draft)).toEqual({
      size: { additions: { min: 10 } },
    });
  });
});

describe("isSameBlock", () => {
  it("treats a value held by an off row as no change", () => {
    const edited = editValues(EMPTY_DRAFT, {
      bots: { [ReviewBots.UNBLOCKED]: BotVerdicts.APPROVED },
    });

    expect(isSameBlock(EMPTY_DRAFT, edited)).toBe(true);
  });

  it("sees a row moved into the One of group", () => {
    const required = placeCondition(
      EMPTY_DRAFT,
      TriggerConditionKinds.CI,
      ConditionPlacements.REQUIRED,
    );
    const grouped = placeCondition(
      required,
      TriggerConditionKinds.CI,
      ConditionPlacements.ANY_GROUP,
    );

    expect(isSameBlock(required, grouped)).toBe(false);
  });
});

describe("findConditionFaults", () => {
  it("finds nothing in a block the save takes", () => {
    const draft = readStoredDraft(STORED_BLOCK);

    expect(draft && hasFaults(findConditionFaults(draft))).toBe(false);
  });

  it("marks an empty block while conditions are on", () => {
    const faults = findConditionFaults(EMPTY_DRAFT);

    expect(faults.empty).toBe(true);
    expect(hasFaults(faults)).toBe(true);
  });

  it("marks a One of group with one condition", () => {
    const draft = placeCondition(
      EMPTY_DRAFT,
      TriggerConditionKinds.CI,
      ConditionPlacements.ANY_GROUP,
    );

    expect(findConditionFaults(draft)).toMatchObject({
      empty: false,
      anyGroup: true,
    });
  });

  it("marks each row whose value the save refuses, in or out of One of", () => {
    const labels = placeCondition(
      EMPTY_DRAFT,
      TriggerConditionKinds.LABELS,
      ConditionPlacements.REQUIRED,
    );
    const sizeInGroup = placeCondition(
      placeCondition(
        labels,
        TriggerConditionKinds.SIZE,
        ConditionPlacements.ANY_GROUP,
      ),
      TriggerConditionKinds.BOTS,
      ConditionPlacements.ANY_GROUP,
    );
    const faults = findConditionFaults(sizeInGroup);

    expect([...faults.kinds].toSorted()).toEqual([
      TriggerConditionKinds.BOTS,
      TriggerConditionKinds.LABELS,
      TriggerConditionKinds.SIZE,
    ]);
    expect(faults.anyGroup).toBe(false);
  });

  it("finds no fault in every push or Only on Generate", () => {
    const everyPush = { ...EMPTY_DRAFT, mode: TriggerModes.EVERY_PUSH };
    const onGenerate = { ...EMPTY_DRAFT, mode: TriggerModes.ONLY_ON_GENERATE };

    expect(hasFaults(findConditionFaults(everyPush))).toBe(false);
    expect(hasFaults(findConditionFaults(onGenerate))).toBe(false);
  });
});

describe("readBound", () => {
  it("reads empty as no bound and digits as a whole number", () => {
    expect(readBound("  ")).toEqual({ ok: true, bound: undefined });
    expect(readBound(" 400 ")).toEqual({ ok: true, bound: 400 });
    expect(readBound("0")).toEqual({ ok: true, bound: 0 });
  });

  it("refuses a fraction, a sign or words", () => {
    expect(readBound("1.5")).toEqual({ ok: false });
    expect(readBound("-3")).toEqual({ ok: false });
    expect(readBound("ten")).toEqual({ ok: false });
  });
});
