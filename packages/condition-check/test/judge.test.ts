import {
  parseInstanceTriggerConditions,
  resolveEffectiveTriggerConditions,
  type EffectiveTriggerConditions,
} from "generators/trigger-conditions";
import {
  TriggerConditionKinds,
  TriggerConditionSetters,
} from "types/trigger-conditions";
import { describe, expect, it } from "vitest";
import { judgeEachCondition } from "../src/evaluate";
import type { ConditionFacts } from "../src/types";

const FACTS: ConditionFacts = {
  draft: true,
  title: "Add widgets",
  headSha: "a".repeat(40),
  baseRef: "main",
  repoPrivate: false,
  labels: ["ready"],
  authorLogin: "octocat",
  pendingReviewRequests: 0,
  stamps: {},
  sizes: { "changed-lines": 120, additions: 100, deletions: 20 },
  changedPaths: [],
  reports: {
    checkRuns: [],
    statuses: [],
    checkRunsForbidden: false,
    statusesForbidden: false,
    reviews: [],
    requiredChecks: [],
  },
};

function resolveInstance(raw: unknown): EffectiveTriggerConditions {
  const parsed = parseInstanceTriggerConditions(raw);
  if (!parsed.ok) {
    throw new Error("the test's trigger conditions failed to parse");
  }
  return resolveEffectiveTriggerConditions(parsed.value, undefined);
}

describe("judgeEachCondition", () => {
  it("judges each condition alone, the any group's members after", () => {
    const effective = resolveInstance({
      readyForReview: "on",
      any: { labels: ["ready"], titleKeywords: ["[brief]"] },
    });

    const verdicts = judgeEachCondition(effective, FACTS);

    expect(verdicts).toEqual([
      {
        kind: TriggerConditionKinds.READY_FOR_REVIEW,
        inAny: false,
        unmet: [
          {
            kind: TriggerConditionKinds.READY_FOR_REVIEW,
            setBy: TriggerConditionSetters.INSTANCE,
          },
        ],
      },
      { kind: TriggerConditionKinds.LABELS, inAny: true, unmet: [] },
      {
        kind: TriggerConditionKinds.TITLE_KEYWORDS,
        inAny: true,
        unmet: [
          {
            kind: TriggerConditionKinds.TITLE_KEYWORDS,
            setBy: TriggerConditionSetters.INSTANCE,
            keywords: ["[brief]"],
          },
        ],
      },
    ]);
  });

  it("judges no condition for a block switched off", () => {
    expect(judgeEachCondition(resolveInstance("off"), FACTS)).toEqual([]);
  });
});
