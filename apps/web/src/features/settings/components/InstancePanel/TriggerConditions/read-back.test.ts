import { CiModes } from "generators/trigger-conditions";
import {
  BotVerdicts,
  ReviewBots,
  SizeMeasures,
  TriggerConditionKinds,
} from "types";
import { describe, expect, it } from "vitest";

import { appI18n } from "@web/i18n/I18nProvider";
import { ChangeMarks } from "../setting-save/types";
import { EMPTY_DRAFT } from "./consts";
import {
  buildChangeReadBack,
  buildReadBack,
  describeConditionLine,
  describeRowValue,
} from "./read-back";
import { readStoredDraft } from "./stored-block";
import { ConditionPlacements, TriggerModes } from "./types";
import { chooseMode, editValues, placeCondition } from "./utils";

const t = appI18n.t;

function readDraft(stored: Parameters<typeof readStoredDraft>[0]) {
  const draft = readStoredDraft(stored);
  if (draft === undefined) {
    throw new Error("expected a readable block");
  }
  return draft;
}

const SAVED = readDraft({
  readyForReview: "on",
  ci: "required",
  any: { labels: ["needs-brief"], titleKeywords: ["[brief]"] },
});

describe("describeConditionLine", () => {
  it("says a named list with one name and with several", () => {
    const one = editValues(EMPTY_DRAFT, {
      names: {
        ...EMPTY_DRAFT.values.names,
        labels: { include: ["needs-brief"], exclude: [] },
      },
    });
    const two = editValues(EMPTY_DRAFT, {
      names: {
        ...EMPTY_DRAFT.values.names,
        labels: { include: ["a", "b"], exclude: [] },
      },
    });

    expect(
      describeConditionLine(t, TriggerConditionKinds.LABELS, one.values),
    ).toBe("It has the label needs-brief");
    expect(
      describeConditionLine(t, TriggerConditionKinds.LABELS, two.values),
    ).toBe("It has one of the labels a, b");
  });

  it.each([
    [{ include: ["a"], exclude: ["wip"] }, "It has the label a, but not wip"],
    [
      { include: ["a", "b"], exclude: ["wip", "stale"] },
      "It has one of the labels a, b, but none of wip, stale",
    ],
    [{ include: [], exclude: ["wip"] }, "It does not have the label wip"],
    [
      { include: [], exclude: ["wip", "stale"] },
      "It has none of the labels wip, stale",
    ],
    [{ include: [], exclude: [] }, "It has a label you name"],
  ])("says the labels %j as a line", (labels, line) => {
    const { values } = editValues(EMPTY_DRAFT, {
      names: { ...EMPTY_DRAFT.values.names, labels },
    });

    expect(describeConditionLine(t, TriggerConditionKinds.LABELS, values)).toBe(
      line,
    );
  });

  it("says an excluded title word and an excluded base branch", () => {
    const { values } = editValues(EMPTY_DRAFT, {
      names: {
        ...EMPTY_DRAFT.values.names,
        "title-keywords": { include: [], exclude: ["wip"] },
        "base-branches": { include: [], exclude: ["release", "legacy"] },
      },
    });

    expect(
      describeConditionLine(t, TriggerConditionKinds.TITLE_KEYWORDS, values),
    ).toBe("Its title does not have the word wip");
    expect(
      describeConditionLine(t, TriggerConditionKinds.BASE_BRANCHES, values),
    ).toBe("It targets none of release, legacy");
  });

  it("quotes a name that holds a comma so it reads as one", () => {
    const named = editValues(EMPTY_DRAFT, {
      names: {
        ...EMPTY_DRAFT.values.names,
        labels: { include: ["needs, brief", "ok"], exclude: [] },
      },
    });

    expect(
      describeConditionLine(t, TriggerConditionKinds.LABELS, named.values),
    ).toBe("It has one of the labels “needs, brief”, ok");
    expect(
      describeRowValue(t, TriggerConditionKinds.LABELS, named.values),
    ).toBe("“needs, brief”, ok");
  });

  it("says named checks, the bots in order and the size bounds", () => {
    const draft = editValues(EMPTY_DRAFT, {
      ci: { mode: CiModes.NAMED, checks: ["build"] },
      bots: {
        [ReviewBots.CLAUDE]: BotVerdicts.CLEAN,
        [ReviewBots.UNBLOCKED]: BotVerdicts.APPROVED,
      },
      size: {
        ...EMPTY_DRAFT.values.size,
        [SizeMeasures.CHANGED_LINES]: { min: 10, max: 400 },
        [SizeMeasures.DELETIONS]: { max: 50 },
      },
    });

    expect(
      describeConditionLine(t, TriggerConditionKinds.CI, draft.values),
    ).toBe("The check build has passed");
    expect(
      describeConditionLine(t, TriggerConditionKinds.BOTS, draft.values),
    ).toBe("Unblocked has approved, Claude Code Review reports clean");
    expect(
      describeConditionLine(t, TriggerConditionKinds.SIZE, draft.values),
    ).toBe("It has 10 to 400 changed lines, at most 50 deleted lines");
  });

  it("says a condition whose value is still missing", () => {
    const { values } = EMPTY_DRAFT;

    expect(describeConditionLine(t, TriggerConditionKinds.BOTS, values)).toBe(
      "A review bot you choose has finished",
    );
    expect(describeConditionLine(t, TriggerConditionKinds.SIZE, values)).toBe(
      "Its size is within a limit you set",
    );
  });
});

describe("describeRowValue", () => {
  it.each([
    [{ include: ["a"], exclude: ["wip"] }, "a, but not wip"],
    [
      { include: ["a"], exclude: ["wip", "stale"] },
      "a, but none of wip, stale",
    ],
    [{ include: [], exclude: ["wip"] }, "not wip"],
    [{ include: [], exclude: ["wip", "stale"] }, "none of wip, stale"],
  ])("shows the labels %j as the row's value", (labels, value) => {
    const { values } = editValues(EMPTY_DRAFT, {
      names: { ...EMPTY_DRAFT.values.names, labels },
    });

    expect(describeRowValue(t, TriggerConditionKinds.LABELS, values)).toBe(
      value,
    );
  });

  it("shows set values and nothing for a row without one", () => {
    const { values } = SAVED;

    expect(describeRowValue(t, TriggerConditionKinds.CI, values)).toBe(
      "Required checks",
    );
    expect(
      describeRowValue(t, TriggerConditionKinds.TITLE_KEYWORDS, values),
    ).toBe("[brief]");
    expect(
      describeRowValue(t, TriggerConditionKinds.READY_FOR_REVIEW, values),
    ).toBeUndefined();
    expect(
      describeRowValue(t, TriggerConditionKinds.BOTS, values),
    ).toBeUndefined();
  });
});

describe("buildReadBack", () => {
  it("lays out required lines and nests the One of group", () => {
    expect(buildReadBack(t, SAVED)).toEqual({
      lead: "Brief a push when all of these are true:",
      lines: [
        { id: "ready-for-review", text: "The pull request is out of draft" },
        { id: "ci", text: "Required CI has passed" },
        {
          id: "any",
          text: "At least one of these:",
          lines: [
            { id: "labels", text: "It has the label needs-brief" },
            { id: "title-keywords", text: "Its title has the word [brief]" },
          ],
        },
      ],
    });
  });

  it("leads with at least one when only One of rows are set", () => {
    const draft = placeCondition(
      SAVED,
      TriggerConditionKinds.READY_FOR_REVIEW,
      ConditionPlacements.OFF,
    );
    const onlyGroup = placeCondition(
      draft,
      TriggerConditionKinds.CI,
      ConditionPlacements.OFF,
    );

    const readBack = buildReadBack(t, onlyGroup);

    expect(readBack.lead).toBe(
      "Brief a push when at least one of these is true:",
    );
    expect(readBack.lines.map((line) => line.id)).toEqual([
      "labels",
      "title-keywords",
    ]);
  });

  it("says saving another mode removes the conditions set", () => {
    const everyPush = chooseMode(SAVED, TriggerModes.EVERY_PUSH);
    const onGenerate = { ...EMPTY_DRAFT, mode: TriggerModes.ONLY_ON_GENERATE };

    expect(buildReadBack(t, everyPush)).toEqual({
      lead: "Brief every push. Saving this removes the conditions you set.",
      lines: [],
    });
    expect(buildReadBack(t, onGenerate).lead).toBe(
      "Brief a push only when someone presses Generate.",
    );
    const keptOnGenerate = chooseMode(SAVED, TriggerModes.ONLY_ON_GENERATE);
    expect(buildReadBack(t, keptOnGenerate).lead).toBe(
      "Brief a push only when someone presses Generate. Saving this removes the conditions you set.",
    );
  });

  it("says no condition is set yet", () => {
    expect(buildReadBack(t, EMPTY_DRAFT)).toEqual({
      lead: "No condition is set yet.",
      lines: [],
    });
  });
});

describe("buildChangeReadBack", () => {
  it("marks lines new, changed or removed against the saved block", () => {
    const moved = placeCondition(
      SAVED,
      TriggerConditionKinds.CI,
      ConditionPlacements.ANY_GROUP,
    );
    const withoutTitle = placeCondition(
      moved,
      TriggerConditionKinds.TITLE_KEYWORDS,
      ConditionPlacements.OFF,
    );
    const draft = placeCondition(
      withoutTitle,
      TriggerConditionKinds.REVIEW_REQUESTED,
      ConditionPlacements.REQUIRED,
    );

    const readBack = buildChangeReadBack(t, SAVED, draft);

    expect(readBack.lines).toEqual([
      { id: "ready-for-review", text: "The pull request is out of draft" },
      {
        id: "review-requested",
        text: "A review has been requested",
        mark: ChangeMarks.NEW,
      },
      {
        id: "any",
        text: "At least one of these:",
        lines: [
          {
            id: "ci",
            text: "Required CI has passed",
            mark: ChangeMarks.CHANGED,
          },
          { id: "labels", text: "It has the label needs-brief" },
        ],
      },
      {
        id: "removed-title-keywords",
        text: "Its title has the word [brief]",
        mark: ChangeMarks.REMOVED,
      },
    ]);
  });

  it("marks a row whose value changed in place", () => {
    const draft = editValues(SAVED, {
      names: {
        ...SAVED.values.names,
        labels: { include: ["needs-brief", "urgent"], exclude: [] },
      },
    });

    const group = buildChangeReadBack(t, SAVED, draft).lines.at(-1);

    expect(group?.lines?.[0]).toEqual({
      id: "labels",
      text: "It has one of the labels needs-brief, urgent",
      mark: ChangeMarks.CHANGED,
    });
  });

  it("marks every line removed when the save briefs every push", () => {
    const draft = chooseMode(SAVED, TriggerModes.EVERY_PUSH);

    const readBack = buildChangeReadBack(t, SAVED, draft);

    expect(readBack.lead).toBe(
      "Brief every push. Saving this removes the conditions you set.",
    );
    expect(readBack.lines.map((line) => line.mark)).toEqual([
      ChangeMarks.REMOVED,
      ChangeMarks.REMOVED,
      ChangeMarks.REMOVED,
      ChangeMarks.REMOVED,
    ]);
  });

  it("marks every line new over an unreadable or every-push block", () => {
    const everyPush = { ...EMPTY_DRAFT, mode: TriggerModes.EVERY_PUSH };

    const overUnreadable = buildChangeReadBack(t, undefined, SAVED);
    const overEveryPush = buildChangeReadBack(t, everyPush, SAVED);

    expect(overUnreadable.lines.map((line) => line.mark)).toEqual([
      ChangeMarks.NEW,
      ChangeMarks.NEW,
      ChangeMarks.NEW,
    ]);
    expect(overEveryPush).toEqual(overUnreadable);
  });
});
