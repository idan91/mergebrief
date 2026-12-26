import { InstanceConfigKeys } from "types/instance-config";
import {
  TriggerConditionKinds,
  TriggerConditionSetters,
} from "types/trigger-conditions";
import { describe, expect, it } from "vitest";

import {
  formatTriggerConditions,
  listTriggerConditionSeeds,
  parseInstanceTriggerConditions,
  parseRepoTriggerConditions,
  readStoredTriggerConditions,
  resolveStoredTriggerConditions,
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
  it("writes a block in the file's shape, parsing back to the same block", () => {
    const parsed = parseInstance(EVERY_INSTANCE_KIND);

    const stored = formatTriggerConditions(parsed);

    expect(stored).toEqual({
      ...EVERY_INSTANCE_KIND,
      readyForReview: "on",
    });
    expect(parseInstance(stored)).toEqual(parsed);
  });

  it("writes an include list alone as a plain list", () => {
    const parsed = parseInstance({ labels: { include: ["ready"] } });

    expect(formatTriggerConditions(parsed)).toEqual({ labels: ["ready"] });
  });

  it.each([
    [{ labels: { include: ["ready"], exclude: ["wip"] } }],
    [{ baseBranches: { exclude: ["release"] } }],
  ])("writes %j with only the lists it sets", (block) => {
    const parsed = parseInstance(block);

    const stored = formatTriggerConditions(parsed);

    expect(stored).toEqual(block);
    expect(parseInstance(stored)).toEqual(parsed);
  });

  it("writes ci: required and never in the words the file uses", () => {
    expect(formatTriggerConditions(parseInstance({ ci: "required" }))).toEqual({
      ci: "required",
    });
    expect(formatTriggerConditions(parseInstance({ never: "on" }))).toEqual({
      never: "on",
    });
  });

  it("writes a block switched off as off", () => {
    expect(formatTriggerConditions(parseInstance("off"))).toBe("off");
  });

  it("seeds the file's block in its stored form, null when it sets none", () => {
    const block = parseInstance({ readyForReview: "on" });

    expect(listTriggerConditionSeeds(block)).toEqual([
      [KEY, { readyForReview: "on" }],
    ]);
    expect(listTriggerConditionSeeds(undefined)).toEqual([[KEY, null]]);
  });

  it("reads no conditions from a missing row or a null one", () => {
    expect(readStoredTriggerConditions(new Map())).toEqual({
      unreadable: false,
    });
    expect(readStoredTriggerConditions(new Map([[KEY, null]]))).toEqual({
      unreadable: false,
    });
  });

  it("reads a stored block through the same check a save runs", () => {
    const settings = new Map<string, unknown>([
      [KEY, { readyForReview: "on", labels: ["ready"] }],
    ]);

    expect(readStoredTriggerConditions(settings)).toEqual({
      unreadable: false,
      block: parseInstance({ readyForReview: "on", labels: ["ready"] }),
    });
  });

  it("reads a refused stored block as unreadable, never as none", () => {
    const settings = new Map<string, unknown>([[KEY, { paths: ["src/**"] }]]);

    expect(readStoredTriggerConditions(settings)).toEqual({
      unreadable: true,
    });
  });
});

describe("the conditions a push meets under the stored block", () => {
  const HOLD_EVERY_PUSH = {
    all: [
      {
        setting: { kind: TriggerConditionKinds.NEVER, value: true },
        setBy: TriggerConditionSetters.INSTANCE,
      },
    ],
    any: [],
  };

  function parseRepo(raw: unknown): TriggerConditionsBlock {
    const parsed = parseRepoTriggerConditions(raw);
    if (!parsed.ok) {
      throw new Error(parsed.error.map((issue) => issue.message).join("; "));
    }
    return parsed.value;
  }

  it("holds every push while the stored block does not parse", () => {
    const stored = readStoredTriggerConditions(
      new Map<string, unknown>([[KEY, { paths: ["src/**"] }]]),
    );

    expect(resolveStoredTriggerConditions(stored, undefined)).toEqual(
      HOLD_EVERY_PUSH,
    );
  });

  it("keeps the hold over a repo that switches its conditions off", () => {
    const stored = readStoredTriggerConditions(new Map([[KEY, "everything"]]));

    expect(resolveStoredTriggerConditions(stored, parseRepo("off"))).toEqual(
      HOLD_EVERY_PUSH,
    );
    expect(
      resolveStoredTriggerConditions(stored, parseRepo({ never: "off" })),
    ).toEqual(HOLD_EVERY_PUSH);
  });

  it("merges a readable block with the repo's as before", () => {
    const stored = readStoredTriggerConditions(
      new Map<string, unknown>([[KEY, { readyForReview: "on" }]]),
    );

    expect(resolveStoredTriggerConditions(stored, undefined)).toEqual({
      all: [
        {
          setting: {
            kind: TriggerConditionKinds.READY_FOR_REVIEW,
            value: true,
          },
          setBy: TriggerConditionSetters.INSTANCE,
        },
      ],
      any: [],
    });
    expect(resolveStoredTriggerConditions(undefined, undefined)).toEqual({
      all: [],
      any: [],
    });
  });
});
