import { ApiErrorCodes, TriggerConditionsTryBounds } from "contract";
import { TriggerConditionKinds } from "types";
import { describe, expect, it } from "vitest";

import { ApiError } from "@web/data/apiFetch";
import { appI18n } from "@web/i18n/I18nProvider";
import { UnknownValues } from "@web/utils/open-enum/types";
import type { TriedPull } from "../../../../types";
import { EMPTY_DRAFT } from "../consts";
import { ConditionPlacements } from "../types";
import { editValues, placeCondition } from "../utils";
import { TrialBlocks, type PullButtonView } from "./types";
import {
  describeTrial,
  encodeTrialDraft,
  findTrialBlock,
  findTriedPull,
  isSameTrial,
  labelPulls,
  readTrialMarks,
} from "./utils";

const t = appI18n.t;
const PUSHED_AT = "2026-12-10T09:00:00Z";

function makePull(repoId: string, prNumber: number, repoSlug: string | null) {
  return {
    repoId,
    prNumber,
    repoSlug,
    title: `Pull ${String(prNumber)}`,
    pushedAt: PUSHED_AT,
  };
}

const PULL: PullButtonView = {
  key: "7#12",
  repoId: "7",
  prNumber: 12,
  label: "#12",
  title: "Fix the login flow",
};

const READY = placeCondition(
  EMPTY_DRAFT,
  TriggerConditionKinds.READY_FOR_REVIEW,
  ConditionPlacements.REQUIRED,
);

describe("labelPulls", () => {
  it("names the number alone while every pull comes from one repository", () => {
    const pulls = [makePull("7", 12, "acme/web"), makePull("7", 9, "acme/web")];

    expect(labelPulls(t, pulls).map((pull) => pull.label)).toEqual([
      "#12",
      "#9",
    ]);
  });

  it("adds each repository's name once two repositories are listed", () => {
    const pulls = [makePull("7", 12, "acme/web"), makePull("8", 3, "acme/api")];

    expect(labelPulls(t, pulls).map((pull) => pull.label)).toEqual([
      "web #12",
      "api #3",
    ]);
  });

  it("names the owner too where two repositories share a name", () => {
    const pulls = [
      makePull("7", 12, "acme/web"),
      makePull("8", 3, "other/web"),
      makePull("9", 5, null),
    ];

    expect(labelPulls(t, pulls)).toEqual([
      {
        key: "7#12",
        repoId: "7",
        prNumber: 12,
        label: "acme/web #12",
        title: "Pull 12",
      },
      {
        key: "8#3",
        repoId: "8",
        prNumber: 3,
        label: "other/web #3",
        title: "Pull 3",
      },
      { key: "9#5", repoId: "9", prNumber: 5, label: "#5", title: "Pull 5" },
    ]);
  });
});

describe("findTrialBlock", () => {
  it("lets a draft the save would take be tried", () => {
    expect(findTrialBlock(READY, encodeTrialDraft(READY))).toBe(undefined);
  });

  it("blocks a draft with a fault the save would refuse", () => {
    const empty = placeCondition(
      EMPTY_DRAFT,
      TriggerConditionKinds.LABELS,
      ConditionPlacements.REQUIRED,
    );

    expect(findTrialBlock(empty, encodeTrialDraft(empty))).toBe(
      TrialBlocks.FAULTY,
    );
  });

  it("blocks a draft whose JSON runs past what the try takes", () => {
    const names = Array.from(
      { length: 50 },
      (_, index) => `${"x".repeat(190)}${String(index)}`,
    );
    const long = editValues(
      placeCondition(
        EMPTY_DRAFT,
        TriggerConditionKinds.LABELS,
        ConditionPlacements.REQUIRED,
      ),
      {
        names: {
          ...EMPTY_DRAFT.values.names,
          [TriggerConditionKinds.LABELS]: { include: names, exclude: [] },
        },
      },
    );
    const encoded = encodeTrialDraft(long);

    expect(encoded.length).toBeGreaterThan(
      TriggerConditionsTryBounds.DRAFT_MAX_LENGTH,
    );
    expect(findTrialBlock(long, encoded)).toBe(TrialBlocks.TOO_LONG);
  });
});

describe("readTrialMarks", () => {
  const tried: TriedPull = {
    headSha: "abc1234",
    outcome: "held",
    conditions: [
      {
        kind: TriggerConditionKinds.READY_FOR_REVIEW,
        inAny: false,
        met: true,
        unmet: [],
      },
      {
        kind: TriggerConditionKinds.LABELS,
        inAny: true,
        met: false,
        unmet: [
          {
            kind: TriggerConditionKinds.LABELS,
            setBy: "instance",
            labels: ["needs-brief"],
          },
        ],
      },
      {
        kind: TriggerConditionKinds.TITLE_KEYWORDS,
        inAny: true,
        met: false,
        unmet: [],
      },
      {
        kind: TriggerConditionKinds.NEVER,
        inAny: false,
        met: false,
        unmet: [],
      },
    ],
  };

  it("marks met rows, and held rows with what held them", () => {
    const marks = readTrialMarks(t, tried, "#12");

    expect(marks.get(TriggerConditionKinds.READY_FOR_REVIEW)).toEqual({
      met: true,
      label: "Met on #12",
      line: undefined,
    });
    const labels = marks.get(TriggerConditionKinds.LABELS);
    expect(labels?.met).toBe(false);
    expect(labels?.label).toBe("Not met on #12");
    expect(labels?.line).toContain("needs-brief");
  });

  it("says not met where the server gave no reason it reads", () => {
    const marks = readTrialMarks(t, tried, "#12");

    expect(marks.get(TriggerConditionKinds.TITLE_KEYWORDS)?.line).toBe(
      "Not met on this pull request.",
    );
  });

  it("leaves out a kind no row shows", () => {
    expect([...readTrialMarks(t, tried, "#12").keys()]).toEqual([
      TriggerConditionKinds.READY_FOR_REVIEW,
      TriggerConditionKinds.LABELS,
      TriggerConditionKinds.TITLE_KEYWORDS,
    ]);
  });
});

describe("describeTrial", () => {
  const answer: TriedPull = {
    headSha: "abc1234",
    outcome: "met",
    conditions: [],
  };
  const standing = { current: true, fetching: false, error: null, answer };

  it("gives the pull request and what a push to it would do", () => {
    expect(describeTrial(t, PULL, standing)).toEqual({
      status: undefined,
      result: {
        label: "#12",
        title: "Fix the login flow",
        verdict: "By these conditions, a push to it now would be briefed.",
      },
    });
  });

  it("reads an outcome it predates neutrally", () => {
    const unknown = { ...answer, outcome: UnknownValues.UNKNOWN };

    expect(
      describeTrial(t, PULL, { ...standing, answer: unknown }).result?.verdict,
    ).toBe("This page cannot read what the server answered for it.");
  });

  it("says the try is under way, then that the draft moved on", () => {
    expect(describeTrial(t, PULL, { ...standing, fetching: true }).status).toBe(
      "Trying #12…",
    );
    expect(describeTrial(t, PULL, { ...standing, current: false })).toEqual({
      status:
        "The conditions changed after #12 was tried. Press it again to try them.",
      result: undefined,
    });
  });

  it("says why a try failed", () => {
    const failures = [
      new ApiError(ApiErrorCodes.NOT_FOUND, 404, "/try"),
      new ApiError(ApiErrorCodes.TRIGGER_CONDITIONS_INVALID, 400, "/try"),
      new Error("offline"),
    ];

    expect(
      failures.map(
        (error) =>
          describeTrial(t, PULL, { ...standing, answer: undefined, error })
            .status,
      ),
    ).toEqual([
      "#12 is no longer open, so it cannot be tried.",
      "The server refused to try these conditions. Fix the condition marked, then press the pull request again.",
      "#12 could not be tried. Nothing has changed. Press it again to try once more.",
    ]);
  });
});

describe("findTriedPull", () => {
  it("names a pull request the list no longer holds by its number", () => {
    const trial = { repoId: "8", prNumber: 40, draft: '"off"' };

    expect(findTriedPull(t, [PULL], trial)).toEqual({
      key: "8#40",
      repoId: "8",
      prNumber: 40,
      label: "#40",
      title: undefined,
    });
    expect(
      findTriedPull(t, [PULL], { ...trial, repoId: "7", prNumber: 12 }),
    ).toBe(PULL);
  });
});

describe("isSameTrial", () => {
  it("tells a press on the same draft from one on a new draft", () => {
    const trial = { repoId: "7", prNumber: 12, draft: '"off"' };

    expect(isSameTrial(trial, { ...trial })).toBe(true);
    expect(isSameTrial(trial, { ...trial, draft: "{}" })).toBe(false);
  });
});
