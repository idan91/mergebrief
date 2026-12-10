import { InstanceConfigKeys } from "types/instance-config";
import { describe, expect, it } from "vitest";

import {
  formatTriggerConditions,
  listTriggerConditionSeeds,
  parseInstanceTriggerConditions,
  readStoredTriggerConditions,
  type TriggerConditionsBlock,
} from "../src/config/trigger-conditions";

const KEY = InstanceConfigKeys.TRIGGER_CONDITIONS;

const EVERY_INSTANCE_KIND = {
  readyForReview: true,
  size: { changedLines: { max: 800 }, additions: { min: 1, max: 500 } },
  labels: ["ready"],
  titleKeywords: ["[brief]"],
  baseBranches: ["main"],
  reviewRequested: "off",
  any: {
    bots: { coderabbit: "approved", claude: "clean" },
    ci: { checks: ["build", "test"] },
  },
};

function parseInstance(raw: unknown): TriggerConditionsBlock {
  const parsed = parseInstanceTriggerConditions(raw);
  if (!parsed.ok) {
    throw new Error(parsed.error.map((issue) => issue.message).join("; "));
  }
  return parsed.value;
}

describe("the stored form of the instance's trigger conditions", () => {
  it("writes a parsed block back in the file's shape, which parses to the same block", () => {
    const parsed = parseInstance(EVERY_INSTANCE_KIND);

    const stored = formatTriggerConditions(parsed);

    expect(stored).toEqual({
      ...EVERY_INSTANCE_KIND,
      readyForReview: "on",
    });
    expect(parseInstance(stored)).toEqual(parsed);
  });

  it("writes ci: required and never in the words the file uses", () => {
    expect(formatTriggerConditions(parseInstance({ ci: "required" }))).toEqual(
      { ci: "required" },
    );
    expect(formatTriggerConditions(parseInstance({ never: "on" }))).toEqual({
      never: "on",
    });
  });

  it("writes a block switched off as off", () => {
    expect(formatTriggerConditions(parseInstance("off"))).toBe("off");
  });

  it("seeds the file's block once in its stored form, and null when the file sets none", () => {
    const block = parseInstance({ readyForReview: "on" });

    expect(listTriggerConditionSeeds(block)).toEqual([
      [KEY, { readyForReview: "on" }],
    ]);
    expect(listTriggerConditionSeeds(undefined)).toEqual([[KEY, null]]);
  });

  it("reads no conditions from a missing row or a null one", () => {
    expect(readStoredTriggerConditions(new Map())).toEqual({
      unreadableKeys: [],
    });
    expect(readStoredTriggerConditions(new Map([[KEY, null]]))).toEqual({
      unreadableKeys: [],
    });
  });

  it("reads a stored block through the same check a save runs", () => {
    const settings = new Map<string, unknown>([
      [KEY, { readyForReview: "on", labels: ["ready"] }],
    ]);

    expect(readStoredTriggerConditions(settings)).toEqual({
      block: parseInstance({ readyForReview: "on", labels: ["ready"] }),
      unreadableKeys: [],
    });
  });

  it("reads a stored block the check refuses as no conditions and names its key", () => {
    const settings = new Map<string, unknown>([[KEY, { paths: ["src/**"] }]]);

    expect(readStoredTriggerConditions(settings)).toEqual({
      unreadableKeys: [KEY],
    });
  });
});
