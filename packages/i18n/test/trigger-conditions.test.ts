import { describe, expect, it } from "vitest";
import {
  BotStates,
  ExcludedConditionKinds,
  ReviewBots,
  SizeBoundSides,
  SizeMeasures,
  TriggerConditionKinds,
  TriggerConditionSetters,
  UnmetConditionKinds,
  type BotState,
} from "types/trigger-conditions";
import {
  createI18n,
  describeAnyGroupMember,
  describeUnmetCondition,
  groupByConfiguredCondition,
  isWaitingCondition,
  sortUnmetConditions,
  type DescribableCondition,
  type UnmetConditionFormat,
} from "../src/index";

const { t } = createI18n();
const REPO = TriggerConditionSetters.REPO;

function formatQuoted(name: string): string {
  return `"${name}"`;
}

function formatQuotedList(names: readonly string[]): string {
  return names.map(formatQuoted).join(" + ");
}

function formatCheckCount(names: readonly string[]): string {
  return `${names.length} checks`;
}

const FORMAT: UnmetConditionFormat = {
  t,
  formatName: formatQuoted,
  formatNames: formatQuotedList,
  formatChecks: formatCheckCount,
};

describe("describeUnmetCondition", () => {
  it("words a flag kind from its catalog key", () => {
    const condition = { kind: TriggerConditionKinds.NEVER, setBy: REPO };

    expect(describeUnmetCondition(condition, FORMAT)).toEqual([
      "Generates only when someone presses Generate",
    ]);
  });

  it("words a size bound by its side", () => {
    const condition = {
      kind: TriggerConditionKinds.SIZE,
      setBy: REPO,
      measure: SizeMeasures.ADDITIONS,
      side: SizeBoundSides.MIN,
      limit: 10,
      actual: 3,
    };

    expect(describeUnmetCondition(condition, FORMAT)).toEqual([
      "3 added lines, under the 10 minimum",
    ]);
  });

  it("writes name lists and the base through the surface's formatters", () => {
    const condition = {
      kind: TriggerConditionKinds.BASE_BRANCHES,
      setBy: REPO,
      base: "dev",
      branches: ["main", "release"],
    };

    expect(describeUnmetCondition(condition, FORMAT)).toEqual([
      'Targets "dev", not one of "main" + "release"',
    ]);
  });

  it("words a base GitHub named none without naming one", () => {
    const condition = {
      kind: TriggerConditionKinds.BASE_BRANCHES,
      setBy: REPO,
      branches: ["main"],
    };

    expect(describeUnmetCondition(condition, FORMAT)).toEqual([
      'Needs "main" as the base branch, and GitHub named none',
    ]);
  });

  it("words each exclude list's hold apart from its include list's", () => {
    const listReasons = (condition: DescribableCondition) =>
      describeUnmetCondition(condition, FORMAT);
    const setBy = REPO;

    expect(
      listReasons({ kind: "excluded-labels", setBy, labels: ["wip"] }),
    ).toEqual(['Has the excluded label "wip"']);
    expect(
      listReasons({ kind: "excluded-labels", setBy, labels: ["wip", "stale"] }),
    ).toEqual(['Has the excluded labels "wip" + "stale"']);
    expect(
      listReasons({
        kind: "excluded-title-keywords",
        setBy,
        keywords: ["wip"],
      }),
    ).toEqual(['Has the excluded word "wip" in the title']);
    expect(
      listReasons({
        kind: "excluded-base-branch",
        setBy,
        base: "release",
        branches: ["release", "legacy"],
      }),
    ).toEqual(['Targets "release", which is excluded']);
    expect(
      listReasons({
        kind: "excluded-base-branch",
        setBy,
        branches: ["release", "legacy"],
      }),
    ).toEqual([
      'Must not target any of "release" + "legacy", and GitHub named no base branch',
    ]);
  });

  it("names the include globs beside the excluded ones only when set", () => {
    const condition = {
      kind: ExcludedConditionKinds.EXCLUDED_PATHS,
      setBy: REPO,
      paths: ["docs/**", "*.md"],
    };

    expect(
      describeUnmetCondition({ ...condition, include: [] }, FORMAT),
    ).toEqual(['Found no changed file outside "docs/**" + "*.md"']);
    expect(
      describeUnmetCondition({ ...condition, include: ["src/**"] }, FORMAT),
    ).toEqual([
      'Found no changed file that matches "src/**" and is outside "docs/**" + "*.md"',
    ]);
  });

  it("counts a bot's issues without reading its verdict", () => {
    const condition = {
      kind: TriggerConditionKinds.BOTS,
      setBy: REPO,
      bot: ReviewBots.CODERABBIT,
      state: BotStates.ISSUES,
      issues: 2,
    };

    expect(describeUnmetCondition(condition, FORMAT)).toEqual([
      "CodeRabbit found 2 issues",
    ]);
  });

  it("gives CI one reason per state with checks, through formatChecks", () => {
    const condition = {
      kind: TriggerConditionKinds.CI,
      setBy: REPO,
      failed: ["lint"],
      running: [],
      missing: ["build", "test"],
      permissionMissing: false,
    };

    expect(describeUnmetCondition(condition, FORMAT)).toEqual([
      "CI failed: 1 checks",
      "Waiting for CI: 2 checks have not reported on this push",
    ]);
  });

  it("words the CI permission beside its failed and running checks", () => {
    const condition = {
      kind: TriggerConditionKinds.CI,
      setBy: REPO,
      failed: ["lint"],
      running: ["e2e"],
      missing: ["build"],
      permissionMissing: true,
    };

    expect(describeUnmetCondition(condition, FORMAT)).toEqual([
      "CI failed: 1 checks",
      "Waiting for CI: 1 checks still running",
      "Can't check CI until this installation accepts MergeBrief's Checks and Commit statuses permissions",
    ]);
  });
});

function makeBot(state: BotState) {
  return { kind: TriggerConditionKinds.BOTS, state };
}

function makeCi(failed: readonly string[], permissionMissing = false) {
  return { kind: TriggerConditionKinds.CI, failed, permissionMissing };
}

const LABELS = { kind: TriggerConditionKinds.LABELS };

describe("isWaitingCondition", () => {
  it.each([BotStates.NOT_STARTED, BotStates.RUNNING])(
    "waits on a bot that is %s",
    (state) => {
      expect(isWaitingCondition(makeBot(state))).toBe(true);
    },
  );

  it.each([
    BotStates.NOT_APPROVED,
    BotStates.ISSUES,
    BotStates.NO_VERDICT,
    BotStates.PERMISSION_MISSING,
  ])("needs a change on a bot that is %s", (state) => {
    expect(isWaitingCondition(makeBot(state))).toBe(false);
  });

  it("waits on CI with nothing failed, and needs a change otherwise", () => {
    expect(isWaitingCondition(makeCi([]))).toBe(true);
    expect(isWaitingCondition(makeCi(["build"]))).toBe(false);
    expect(isWaitingCondition(makeCi([], true))).toBe(false);
  });

  it("never waits on a kind its state does not decide", () => {
    expect(isWaitingCondition(LABELS)).toBe(false);
  });

  it("waits on an any group when one member waits", () => {
    const waiting = {
      kind: UnmetConditionKinds.ANY,
      conditions: [LABELS, makeBot(BotStates.RUNNING)],
    };
    const blocked = { kind: UnmetConditionKinds.ANY, conditions: [LABELS] };

    expect(isWaitingCondition(waiting)).toBe(true);
    expect(isWaitingCondition(blocked)).toBe(false);
  });
});

describe("isWaitingCondition on one condition with several items", () => {
  const ANY = UnmetConditionKinds.ANY;
  const running = makeBot(BotStates.RUNNING);

  it("needs a change when another bot of the list found issues", () => {
    const conditions = [running, makeBot(BotStates.ISSUES)];

    expect(isWaitingCondition({ kind: ANY, conditions })).toBe(false);
  });

  it("waits when every bot of the list is still working", () => {
    const conditions = [running, makeBot(BotStates.NOT_STARTED)];

    expect(isWaitingCondition({ kind: ANY, conditions })).toBe(true);
  });

  it("waits on CI beside a bot list someone must act on", () => {
    const conditions = [running, makeBot(BotStates.ISSUES), makeCi([])];

    expect(isWaitingCondition({ kind: ANY, conditions })).toBe(true);
  });
});

describe("groupByConfiguredCondition", () => {
  it("keeps both lists of one condition together, each kind apart", () => {
    const labels = {
      kind: TriggerConditionKinds.LABELS,
      setBy: REPO,
      labels: ["ready"],
    };
    const excludedLabels = {
      kind: ExcludedConditionKinds.EXCLUDED_LABELS,
      setBy: REPO,
      labels: ["wip"],
    };
    const excludedTitle = {
      kind: ExcludedConditionKinds.EXCLUDED_TITLE_KEYWORDS,
      setBy: REPO,
      keywords: ["draft"],
    };

    const members = groupByConfiguredCondition([
      labels,
      excludedTitle,
      excludedLabels,
    ]);

    expect(members).toEqual([
      { setBy: REPO, items: [labels, excludedLabels] },
      { setBy: REPO, items: [excludedTitle] },
    ]);
  });
});

describe("describeAnyGroupMember", () => {
  it("joins what one condition needs and names its owner once", () => {
    const [member] = groupByConfiguredCondition<DescribableCondition>([
      {
        kind: TriggerConditionKinds.LABELS,
        setBy: REPO,
        labels: ["ready"],
      },
      {
        kind: ExcludedConditionKinds.EXCLUDED_LABELS,
        setBy: REPO,
        labels: ["wip"],
      },
    ]);
    if (member === undefined) {
      throw new Error("no member");
    }

    expect(describeAnyGroupMember(member, FORMAT)).toEqual([
      'Needs the label "ready". Has the excluded label "wip" (this repository\'s setting)',
    ]);
  });

  it("gives no line for a CI item that names nothing", () => {
    const ci = {
      kind: TriggerConditionKinds.CI,
      setBy: REPO,
      failed: [],
      running: [],
      missing: [],
      permissionMissing: false,
    } as const;

    const lines = describeAnyGroupMember({ setBy: REPO, items: [ci] }, FORMAT);

    expect(lines).toEqual([]);
  });
});

describe("sortUnmetConditions", () => {
  it("puts waits first, then blockers, then any groups, each in order", () => {
    const group = { kind: UnmetConditionKinds.ANY, conditions: [LABELS] };
    const failedCi = makeCi(["build"]);
    const runningBot = makeBot(BotStates.RUNNING);
    const runningCi = makeCi([]);

    const sorted = sortUnmetConditions([
      group,
      failedCi,
      runningBot,
      LABELS,
      runningCi,
    ]);

    expect(sorted).toEqual([runningBot, runningCi, failedCi, LABELS, group]);
  });
});
