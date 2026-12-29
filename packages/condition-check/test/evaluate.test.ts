import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type {
  CheckRun,
  CommitStatus,
  RequiredStatusCheck,
  SubmittedReview,
} from "github";
import type { Mutable } from "types/utils";
import type {
  EffectiveTriggerConditions,
  NameListSetting,
  TriggerConditionSetting,
} from "generators/trigger-conditions";
import type {
  UnmetCondition,
  UnmetPlainCondition,
} from "types/trigger-conditions";
import {
  addPathsMatch,
  awaitsStatusCheck,
  canLaterLabelHold,
  deriveOwedStamps,
  digestPathGlobs,
  evaluateTriggerConditions,
  isVerdictOnPaths,
} from "../src/evaluate";
import type { ConditionFacts, HeadReports } from "../src/types";
import { isWaitingCondition } from "i18n";
import { createLogger, type Logger } from "logging";

const HEAD = "a".repeat(40);

const NO_REPORTS: HeadReports = {
  checkRuns: [],
  statuses: [],
  checkRunsForbidden: false,
  statusesForbidden: false,
  reviews: [],
  requiredChecks: [],
};

const BASE_FACTS: ConditionFacts = {
  draft: false,
  title: "Add widgets",
  headSha: HEAD,
  baseRef: "main",
  repoPrivate: false,
  labels: [],
  authorLogin: "octocat",
  pendingReviewRequests: 0,
  stamps: {},
  sizes: { "changed-lines": 120, additions: 100, deletions: 20 },
  changedPaths: ["src/widgets/index.ts"],
  reports: NO_REPORTS,
};

const LISTED_PATH_COUNT = 3_000;
const MISS_COUNT = LISTED_PATH_COUNT - 1;
const PADDED_NAME_LENGTH = 195;
const COSTLY_GLOB_LITERAL_LENGTH = 196;
const COSTLY_GLOB = `**/${"x".repeat(COSTLY_GLOB_LITERAL_LENGTH)}*`;

function includeNames(include: readonly string[]): NameListSetting {
  return { include, exclude: [] };
}

/** The stamp digest of an include list alone. */
function digestIncluded(...include: readonly string[]): string {
  const globs = includeNames(include);
  return digestPathGlobs(globs);
}

function excludeNames(exclude: readonly string[]): NameListSetting {
  return { include: [], exclude };
}

function makePaddedMisses(prefix: string, count = MISS_COUNT): string[] {
  return Array.from(
    { length: count },
    (_, index) => `${prefix}${String(index).padStart(PADDED_NAME_LENGTH, "0")}`,
  );
}

function stubLogger(lines: Record<string, unknown>[]): Logger {
  return createLogger({
    env: {},
    destination: {
      write: (line: string) => void lines.push(JSON.parse(line)),
    },
  });
}

function makeFacts(overrides: Partial<ConditionFacts> = {}): ConditionFacts {
  return { ...BASE_FACTS, ...overrides };
}

function makeFactsWithoutBase(): ConditionFacts {
  const { baseRef: _absent, ...facts } = BASE_FACTS;
  return facts;
}

function makeEffective(
  setting: TriggerConditionSetting,
): EffectiveTriggerConditions {
  return { all: [{ setting, setBy: "repo" }], any: [] };
}

function evaluateOne(
  setting: TriggerConditionSetting,
  overrides: Partial<ConditionFacts> = {},
) {
  const effective = makeEffective(setting);
  const facts = addPathsMatch(effective, makeFacts(overrides));
  return evaluateTriggerConditions(effective, facts);
}

describe("evaluateTriggerConditions, size", () => {
  it.each([
    [99, false],
    [100, true],
    [500, true],
    [501, false],
  ])("checks changed lines %i against 100..500, met %s", (lines, met) => {
    const unmet = evaluateOne(
      { kind: "size", value: { "changed-lines": { min: 100, max: 500 } } },
      { sizes: { "changed-lines": lines, additions: 0, deletions: 0 } },
    );

    expect(unmet.length === 0).toBe(met);
  });

  it("names the missed max with the measure, limit and actual", () => {
    const unmet = evaluateOne(
      { kind: "size", value: { additions: { max: 50 } } },
      { sizes: { "changed-lines": 120, additions: 100, deletions: 20 } },
    );

    expect(unmet).toEqual([
      {
        kind: "size",
        setBy: "repo",
        measure: "additions",
        side: "max",
        limit: 50,
        actual: 100,
      },
    ]);
  });

  it("emits one item per missed bound across measures", () => {
    const unmet = evaluateOne(
      {
        kind: "size",
        value: {
          "changed-lines": { max: 10 },
          additions: { max: 500 },
          deletions: { min: 30 },
        },
      },
      { sizes: { "changed-lines": 120, additions: 100, deletions: 20 } },
    );

    expect(unmet).toEqual([
      {
        kind: "size",
        setBy: "repo",
        measure: "changed-lines",
        side: "max",
        limit: 10,
        actual: 120,
      },
      {
        kind: "size",
        setBy: "repo",
        measure: "deletions",
        side: "min",
        limit: 30,
        actual: 20,
      },
    ]);
  });
});

describe("evaluateTriggerConditions, labels", () => {
  it("is met when the pull request carries one of the labels", () => {
    const unmet = evaluateOne(
      { kind: "labels", value: includeNames(["needs-brief", "large"]) },
      { labels: ["bug", "large"] },
    );

    expect(unmet).toEqual([]);
  });

  it("matches label names without regard to case", () => {
    const unmet = evaluateOne(
      { kind: "labels", value: includeNames(["Needs-Brief"]) },
      { labels: ["needs-brief"] },
    );

    expect(unmet).toEqual([]);
  });

  it("names every configured label when none is carried", () => {
    const unmet = evaluateOne(
      { kind: "labels", value: includeNames(["needs-brief", "large"]) },
      { labels: ["bug"] },
    );

    expect(unmet).toEqual([
      { kind: "labels", setBy: "repo", labels: ["needs-brief", "large"] },
    ]);
  });
});

describe("evaluateTriggerConditions, excluded labels", () => {
  it("holds on each excluded label the pull request carries, ignoring case", () => {
    const unmet = evaluateOne(
      { kind: "labels", value: excludeNames(["WIP", "blocked", "stale"]) },
      { labels: ["wip", "bug", "stale"] },
    );

    expect(unmet).toEqual([
      { kind: "excluded-labels", setBy: "repo", labels: ["WIP", "stale"] },
    ]);
  });

  it("is met with none of them and no include list", () => {
    const unmet = evaluateOne(
      { kind: "labels", value: excludeNames(["wip"]) },
      { labels: ["bug"] },
    );

    expect(unmet).toEqual([]);
  });

  it("holds on an excluded label even when an included one matches", () => {
    const unmet = evaluateOne(
      {
        kind: "labels",
        value: { include: ["needs-brief"], exclude: ["wip"] },
      },
      { labels: ["needs-brief", "wip"] },
    );

    expect(unmet).toEqual([
      { kind: "excluded-labels", setBy: "repo", labels: ["wip"] },
    ]);
  });

  it("names the missing include beside the excluded label", () => {
    const unmet = evaluateOne(
      {
        kind: "labels",
        value: { include: ["needs-brief"], exclude: ["wip"] },
      },
      { labels: ["wip"] },
    );

    expect(unmet).toEqual([
      { kind: "labels", setBy: "repo", labels: ["needs-brief"] },
      { kind: "excluded-labels", setBy: "repo", labels: ["wip"] },
    ]);
  });
});

describe("evaluateTriggerConditions, a name in both lists", () => {
  it("never asks for a label that exclude forbids, whatever its case", () => {
    const value = { include: ["ready", "WIP"], exclude: ["wip"] };

    expect(evaluateOne({ kind: "labels", value }, { labels: [] })).toEqual([
      { kind: "labels", setBy: "repo", labels: ["ready"] },
    ]);
  });

  it("lets exclude win when the push carries that label", () => {
    const value = { include: ["ready", "wip"], exclude: ["wip"] };

    expect(evaluateOne({ kind: "labels", value }, { labels: ["wip"] })).toEqual(
      [{ kind: "excluded-labels", setBy: "repo", labels: ["wip"] }],
    );
  });

  it("never asks for a title phrase that holds an excluded word", () => {
    const value = { include: ["fix wip", "wipe"], exclude: ["wip"] };
    const title = "Add widgets";

    expect(evaluateOne({ kind: "title-keywords", value }, { title })).toEqual([
      { kind: "title-keywords", setBy: "repo", keywords: ["wipe"] },
    ]);
  });

  it("never asks for an excluded branch", () => {
    const value = { include: ["main", "release"], exclude: ["release"] };
    const baseRef = "dev";

    expect(evaluateOne({ kind: "base-branches", value }, { baseRef })).toEqual([
      {
        kind: "base-branches",
        setBy: "repo",
        base: "dev",
        branches: ["main"],
      },
    ]);
  });

  it("asks for the names as configured when exclude forbids them all", () => {
    const value = { include: ["wip"], exclude: ["wip"] };

    expect(evaluateOne({ kind: "labels", value }, { labels: [] })).toEqual([
      { kind: "labels", setBy: "repo", labels: ["wip"] },
    ]);
  });
});

describe("evaluateTriggerConditions, excluded title keywords", () => {
  it("holds on each excluded word in the title", () => {
    const unmet = evaluateOne(
      { kind: "title-keywords", value: excludeNames(["wip", "draft"]) },
      { title: "WIP: add widgets" },
    );

    expect(unmet).toEqual([
      { kind: "excluded-title-keywords", setBy: "repo", keywords: ["wip"] },
    ]);
  });

  it("passes an excluded word found only inside a longer one", () => {
    const unmet = evaluateOne(
      { kind: "title-keywords", value: excludeNames(["wip"]) },
      { title: "Wipe the cache" },
    );

    expect(unmet).toEqual([]);
  });
});

describe("evaluateTriggerConditions, excluded base branches", () => {
  const notRelease: TriggerConditionSetting = {
    kind: "base-branches",
    value: excludeNames(["release", "legacy"]),
  };

  it("holds a pull request into an excluded branch", () => {
    const unmet = evaluateOne(notRelease, { baseRef: "release" });

    expect(unmet).toEqual([
      {
        kind: "excluded-base-branch",
        setBy: "repo",
        base: "release",
        branches: ["release", "legacy"],
      },
    ]);
  });

  it("is met by any other branch", () => {
    expect(evaluateOne(notRelease, { baseRef: "main" })).toEqual([]);
  });

  it("holds without a base when GitHub named none", () => {
    const unmet = evaluateTriggerConditions(
      makeEffective(notRelease),
      makeFactsWithoutBase(),
    );

    expect(unmet).toStrictEqual([
      {
        kind: "excluded-base-branch",
        setBy: "repo",
        branches: ["release", "legacy"],
      },
    ]);
  });

  it("names an excluded base once, not as missing from include too", () => {
    const unmet = evaluateOne(
      {
        kind: "base-branches",
        value: { include: ["main"], exclude: ["release"] },
      },
      { baseRef: "release" },
    );

    expect(unmet.map((item) => item.kind)).toEqual(["excluded-base-branch"]);
  });
});

describe("evaluateTriggerConditions, titleKeywords", () => {
  it.each([
    ["WIP: add widgets", "wip"],
    ["[Brief] add widgets", "brief"],
    ["Add widgets (ready for review)", "Ready for review"],
    ["chore: tidy", "chore:"],
    ["Fix the [skip-brief] path", "[skip-brief]"],
  ])("finds a keyword in %j", (title, keyword) => {
    const unmet = evaluateOne(
      { kind: "title-keywords", value: includeNames([keyword]) },
      { title },
    );

    expect(unmet).toEqual([]);
  });

  it.each([
    ["生成简报", "简报"],
    ["レビュー依頼: 機能追加", "レビュー"],
  ])("finds a keyword in a script without spaces in %j", (title, keyword) => {
    const unmet = evaluateOne(
      { kind: "title-keywords", value: includeNames([keyword]) },
      { title },
    );

    expect(unmet).toEqual([]);
  });

  it.each([
    ["Wipe the cache", "wip"],
    ["Add a prefix", "fix"],
    ["Debriefing notes", "brief"],
  ])("does not find a keyword inside a longer word in %j", (title, keyword) => {
    const unmet = evaluateOne(
      { kind: "title-keywords", value: includeNames([keyword]) },
      { title },
    );

    expect(unmet).toEqual([
      { kind: "title-keywords", setBy: "repo", keywords: [keyword] },
    ]);
  });

  it("reads a keyword's regex characters literally", () => {
    const unmet = evaluateOne(
      { kind: "title-keywords", value: includeNames(["a.b"]) },
      { title: "axb release" },
    );

    expect(unmet).toHaveLength(1);
  });
});

describe("evaluateTriggerConditions, baseBranches", () => {
  it("is met when the direct base is one of the branches", () => {
    const unmet = evaluateOne(
      { kind: "base-branches", value: includeNames(["main", "release"]) },
      { baseRef: "release" },
    );

    expect(unmet).toEqual([]);
  });

  it("holds a stacked pull request into another branch", () => {
    const unmet = evaluateOne(
      { kind: "base-branches", value: includeNames(["main"]) },
      { baseRef: "feature/parent" },
    );

    expect(unmet).toEqual([
      {
        kind: "base-branches",
        setBy: "repo",
        base: "feature/parent",
        branches: ["main"],
      },
    ]);
  });

  it("holds without a base when GitHub named none", () => {
    const branches = includeNames(["main"]);
    const effective = makeEffective({ kind: "base-branches", value: branches });

    const unmet = evaluateTriggerConditions(effective, makeFactsWithoutBase());

    expect(unmet).toStrictEqual([
      { kind: "base-branches", setBy: "repo", branches: ["main"] },
    ]);
  });

  it("compares branch names with case, as git does", () => {
    const unmet = evaluateOne(
      { kind: "base-branches", value: includeNames(["Main"]) },
      { baseRef: "main" },
    );

    expect(unmet).toHaveLength(1);
  });
});

describe("evaluateTriggerConditions, reviewRequested", () => {
  it.each([
    [0, false],
    [1, true],
    [3, true],
  ])("with %i pending requests is met %s", (pending, met) => {
    const unmet = evaluateOne(
      { kind: "review-requested", value: true },
      { pendingReviewRequests: pending },
    );

    expect(unmet.length === 0).toBe(met);
  });

  it("names the unmet request with its source", () => {
    const unmet = evaluateOne({ kind: "review-requested", value: true });

    expect(unmet).toEqual([{ kind: "review-requested", setBy: "repo" }]);
  });

  it("stays met by its stamp once GitHub dropped the request", () => {
    const unmet = evaluateOne(
      { kind: "review-requested", value: true },
      { stamps: { reviewRequestedMetAt: new Date() } },
    );

    expect(unmet).toEqual([]);
  });

  it.each<[string, SubmittedReview, boolean]>([
    [
      "a collaborator's",
      makeAuthoredReview({ authorLogin: "bob", authorType: "User" }),
      true,
    ],
    [
      "an owner's",
      makeAuthoredReview({ authorLogin: "bob", authorAssociation: "OWNER" }),
      true,
    ],
    [
      "a member's",
      makeAuthoredReview({ authorLogin: "bob", authorAssociation: "MEMBER" }),
      true,
    ],
    [
      "an outsider's",
      makeAuthoredReview({ authorLogin: "eve", authorAssociation: "NONE" }),
      false,
    ],
    [
      "a past contributor's",
      makeAuthoredReview({
        authorLogin: "eve",
        authorAssociation: "CONTRIBUTOR",
      }),
      false,
    ],
    [
      "an unknown association's",
      { reviewId: 1n, state: "COMMENTED", authorLogin: "eve" },
      false,
    ],
    [
      "a bot's",
      makeAuthoredReview({ authorLogin: "copilot", authorType: "Bot" }),
      false,
    ],
    ["the author's own", makeAuthoredReview({ authorLogin: "octocat" }), false],
  ])("on %s review alone is met %s", (_case, review, met) => {
    const unmet = evaluateOne(
      { kind: "review-requested", value: true },
      { reports: { ...NO_REPORTS, reviews: [review] } },
    );

    expect(unmet.length === 0).toBe(met);
  });
});

function makeAuthoredReview(author: Partial<SubmittedReview>): SubmittedReview {
  return {
    reviewId: 1n,
    state: "COMMENTED",
    authorAssociation: "COLLABORATOR",
    ...author,
  };
}

describe("deriveOwedStamps", () => {
  const reviewRequested = makeEffective({
    kind: "review-requested",
    value: true,
  });
  const payments = makeEffective({
    kind: "paths",
    value: includeNames(["src/payments/**"]),
  });

  it("owes the review stamp on a pending request", () => {
    const owed = deriveOwedStamps(
      reviewRequested,
      makeFacts({ pendingReviewRequests: 1 }),
    );

    expect(owed).toEqual({ reviewRequested: true });
  });

  it("owes no review stamp once stamped or with the condition unset", () => {
    const stamped = deriveOwedStamps(
      reviewRequested,
      makeFacts({
        pendingReviewRequests: 1,
        stamps: { reviewRequestedMetAt: new Date() },
      }),
    );
    const unset = deriveOwedStamps(
      payments,
      makeFacts({ pendingReviewRequests: 1 }),
    );

    expect([stamped, unset]).toEqual([
      { reviewRequested: false },
      { reviewRequested: false },
    ]);
  });

  it("owes the paths stamp with the globs' digest on a match", () => {
    const facts = makeFacts({ changedPaths: ["src/payments/refund.ts"] });
    const owed = deriveOwedStamps(payments, addPathsMatch(payments, facts));

    expect(owed).toEqual({
      reviewRequested: false,
      pathsDigest: digestIncluded("src/payments/**"),
    });
  });

  it.each<[string, Partial<ConditionFacts>]>([
    ["no match", { changedPaths: ["docs/guide.md"] }],
    ["unread paths", { changedPaths: undefined }],
    [
      "a stamp under the same globs",
      {
        changedPaths: ["src/payments/refund.ts"],
        stamps: {
          pathsMetDigest: digestIncluded("src/payments/**"),
        },
      },
    ],
  ])("owes no paths stamp on %s", (_case, overrides) => {
    const facts = addPathsMatch(payments, makeFacts(overrides));
    const owed = deriveOwedStamps(payments, facts);

    expect(owed.pathsDigest).toBeUndefined();
  });
});

describe("evaluateTriggerConditions, paths", () => {
  it("is met when a changed file matches one of the globs", () => {
    const unmet = evaluateOne(
      { kind: "paths", value: includeNames(["docs/**", "src/widgets/*.ts"]) },
      { changedPaths: ["README.md", "src/widgets/index.ts"] },
    );

    expect(unmet).toEqual([]);
  });

  it("names every configured glob when no changed file matches", () => {
    const unmet = evaluateOne(
      { kind: "paths", value: includeNames(["src/payments/**", "*.sql"]) },
      { changedPaths: ["src/widgets/index.ts", "db/001.sql"] },
    );

    expect(unmet).toEqual([
      { kind: "paths", setBy: "repo", paths: ["src/payments/**", "*.sql"] },
    ]);
  });

  it.each([
    ["src/**", "src/a/b/c.ts", true],
    ["src/**/*.ts", "src/c.ts", true],
    ["**/*.sql", "db/migrations/001.sql", true],
    ["**/*.sql", "001.sql", true],
    ["**/package.json", "package.json", true],
    ["**/Dockerfile", "Dockerfile", true],
    ["**/package.json", "apps/web/package.json", true],
    ["**/package.json", "apps/web/package.json.bak", false],
    ["**/Dockerfile", "docker/Dockerfile.dev", false],
    ["src/*", "src/a/b.ts", false],
    ["src/**/fixtures/**", "src/notfixtures/a.json", false],
    ["Src/**", "src/a.ts", false],
  ])("matches %s against %s: %s", (glob, path, met) => {
    const unmet = evaluateOne(
      { kind: "paths", value: includeNames([glob]) },
      { changedPaths: [path] },
    );

    expect(unmet.length === 0).toBe(met);
  });

  it("holds a pull request that changes no file", () => {
    const unmet = evaluateOne(
      { kind: "paths", value: includeNames(["**"]) },
      { changedPaths: [] },
    );

    expect(unmet).toHaveLength(1);
  });

  it("holds once the scan outruns its step budget", () => {
    const misses = makePaddedMisses("src/");
    const lastMatches = `a/${"x".repeat(COSTLY_GLOB_LITERAL_LENGTH + 1)}`;
    const previousPaths = ["old/a.ts", "old/b.ts"];

    const lines: Record<string, unknown>[] = [];
    const effective = makeEffective({
      kind: "paths",
      value: includeNames([COSTLY_GLOB]),
    });
    const facts = makeFacts({
      changedPaths: [...misses, lastMatches],
      previousPaths,
    });

    const matched = addPathsMatch(effective, facts, stubLogger(lines));
    const unmet = evaluateTriggerConditions(effective, matched);

    expect(unmet).toHaveLength(1);
    expect(lines).toEqual([
      expect.objectContaining({
        level: "warn",
        globs: 1,
        paths: LISTED_PATH_COUNT + previousPaths.length,
      }),
    ]);
  });

  it("skips paths outside a glob's literal prefix at no cost", () => {
    const misses = makePaddedMisses("other/");

    const unmet = evaluateOne(
      {
        kind: "paths",
        value: includeNames(["src/payments/handlers/refunds/stripe/**"]),
      },
      {
        changedPaths: [
          ...misses,
          "src/payments/handlers/refunds/stripe/charge.ts",
        ],
      },
    );

    expect(unmet).toEqual([]);
  });

  it("skips paths outside a glob's literal suffix at no cost", () => {
    const misses = makePaddedMisses("src/");

    const unmet = evaluateOne(
      {
        kind: "paths",
        value: includeNames(["**/*.generated-migration-snapshot.sql"]),
      },
      { changedPaths: [...misses, "db/001.generated-migration-snapshot.sql"] },
    );

    expect(unmet).toEqual([]);
  });

  it("tries the glob with the longest literal prefix first", () => {
    const misses = makePaddedMisses("src/");

    const unmet = evaluateOne(
      { kind: "paths", value: includeNames([COSTLY_GLOB, "src/payments/**"]) },
      { changedPaths: [...misses, "src/payments/charge.ts"] },
    );

    expect(unmet).toEqual([]);
  });

  it("matches a mass rename's last new path within the step budget", () => {
    const renamedTo = makePaddedMisses("apps/");
    const renamedFrom = makePaddedMisses("libs/");

    const unmet = evaluateOne(
      {
        kind: "paths",
        value: includeNames([
          "**/payments/**",
          "**/billing/**",
          "**/ledger/**",
        ]),
      },
      {
        changedPaths: [...renamedTo, "services/ledger/post.ts"],
        previousPaths: renamedFrom,
      },
    );

    expect(unmet).toEqual([]);
  });

  it("matches a mass rename's last old path within the step budget", () => {
    const renamedTo = makePaddedMisses("apps/", LISTED_PATH_COUNT);
    const renamedFrom = makePaddedMisses("libs/");

    const unmet = evaluateOne(
      {
        kind: "paths",
        value: includeNames([
          "**/payments/**",
          "**/billing/**",
          "**/ledger/**",
        ]),
      },
      {
        changedPaths: renamedTo,
        previousPaths: [...renamedFrom, "services/ledger/post.ts"],
      },
    );

    expect(unmet).toEqual([]);
  });

  it("matches a rename by its old path once every new path misses", () => {
    const unmet = evaluateOne(
      { kind: "paths", value: includeNames(["src/payments/**"]) },
      {
        changedPaths: ["archive/refund.ts"],
        previousPaths: ["src/payments/refund.ts"],
      },
    );

    expect(unmet).toEqual([]);
  });

  it("stays met by a stamp under the same globs, whatever the files", () => {
    const unmet = evaluateOne(
      { kind: "paths", value: includeNames(["src/payments/**", "*.sql"]) },
      {
        changedPaths: ["docs/guide.md"],
        stamps: { pathsMetDigest: digestIncluded("*.sql", "src/payments/**") },
      },
    );

    expect(unmet).toEqual([]);
  });

  it("checks again once the globs differ from the stamp's", () => {
    const unmet = evaluateOne(
      { kind: "paths", value: includeNames(["src/payments/**"]) },
      {
        changedPaths: ["docs/guide.md"],
        stamps: { pathsMetDigest: digestIncluded("docs/**") },
      },
    );

    expect(unmet).toHaveLength(1);
  });

  it("reads unread changed paths as met", () => {
    const effective = makeEffective({
      kind: "paths",
      value: includeNames(["src/payments/**"]),
    });

    const unmet = evaluateTriggerConditions(effective, {
      ...BASE_FACTS,
      changedPaths: undefined,
    });

    expect(unmet).toEqual([]);
  });
});

describe("evaluateTriggerConditions, excluded paths", () => {
  const notDocs: TriggerConditionSetting = {
    kind: "paths",
    value: excludeNames(["docs/**", "*.md"]),
  };
  const sourceNotFixtures = {
    kind: "paths",
    value: { include: ["src/**"], exclude: ["src/fixtures/**"] },
  } as const satisfies TriggerConditionSetting;

  it("holds when every changed file is excluded", () => {
    const unmet = evaluateOne(notDocs, {
      changedPaths: ["docs/guide.md", "README.md"],
    });

    expect(unmet).toEqual([
      {
        kind: "excluded-paths",
        setBy: "repo",
        paths: ["docs/**", "*.md"],
        include: [],
      },
    ]);
  });

  it("is met once one changed file is not excluded", () => {
    const unmet = evaluateOne(notDocs, {
      changedPaths: ["docs/guide.md", "src/a.ts"],
    });

    expect(unmet).toEqual([]);
  });

  it("holds a pull request that changes no file", () => {
    expect(evaluateOne(notDocs, { changedPaths: [] })).toHaveLength(1);
  });

  it.each([
    [["src/a.ts"], true],
    [["src/fixtures/a.json", "src/a.ts"], true],
    [["src/fixtures/a.json"], false],
    [["src/fixtures/a.json", "docs/guide.md"], false],
  ])(
    "needs an included file that is not excluded: %j, met %s",
    (changed, met) => {
      const unmet = evaluateOne(sourceNotFixtures, { changedPaths: changed });

      expect(unmet.length === 0).toBe(met);
    },
  );

  it("names both lists when a file has to match include too", () => {
    const unmet = evaluateOne(sourceNotFixtures, {
      changedPaths: ["src/fixtures/a.json"],
    });

    expect(unmet).toEqual([
      {
        kind: "excluded-paths",
        setBy: "repo",
        paths: ["src/fixtures/**"],
        include: ["src/**"],
      },
    ]);
  });

  it("keeps an include-only stamp's digest as earlier releases wrote it", () => {
    const written = createHash("sha256").update('["*.sql","src/**"]');
    const globs = includeNames(["src/**", "*.sql"]);

    expect(digestPathGlobs(globs)).toBe(written.digest("hex"));
  });

  it("checks again once the exclude list changes, not its order", () => {
    const stamps = {
      pathsMetDigest: digestPathGlobs(excludeNames(["*.md", "docs/**"])),
    };
    const changedPaths = ["docs/guide.md"];
    const edited: TriggerConditionSetting = {
      kind: "paths",
      value: excludeNames(["docs/**"]),
    };

    expect(evaluateOne(notDocs, { changedPaths, stamps })).toEqual([]);
    expect(evaluateOne(edited, { changedPaths, stamps })).toHaveLength(1);
  });

  it.each([
    ["the include list", ["lib/**"], ["src/fixtures/**"]],
    ["the exclude list", ["src/**"], ["src/generated/**"]],
    ["the side a glob is on", ["src/fixtures/**"], ["src/**"]],
  ])(
    "checks again once %s changes while both are set",
    (_case, include, exclude) => {
      const stamps = {
        pathsMetDigest: digestPathGlobs(sourceNotFixtures.value),
      };
      const changedPaths = ["docs/guide.md"];
      const edited: TriggerConditionSetting = {
        kind: "paths",
        value: { include, exclude },
      };

      expect(evaluateOne(sourceNotFixtures, { changedPaths, stamps })).toEqual(
        [],
      );
      expect(evaluateOne(edited, { changedPaths, stamps })).toHaveLength(1);
    },
  );

  it("holds, unstamped, once the exclude globs outrun the step budget", () => {
    const matchingName = "x".repeat(COSTLY_GLOB_LITERAL_LENGTH);
    const excludedPaths = Array.from(
      { length: LISTED_PATH_COUNT },
      (_, index) => `${String(index)}/${matchingName}`,
    );
    const effective = makeEffective({
      kind: "paths",
      value: excludeNames([COSTLY_GLOB]),
    });
    const facts = makeFacts({ changedPaths: [...excludedPaths, "src/a.ts"] });
    const lines: Record<string, unknown>[] = [];

    const matched = addPathsMatch(effective, facts, stubLogger(lines));
    const owed = deriveOwedStamps(effective, matched);

    expect(evaluateTriggerConditions(effective, matched)).toHaveLength(1);
    expect(owed.pathsDigest).toBeUndefined();
    expect(lines).toEqual([expect.objectContaining({ level: "warn" })]);
  });
});

describe("canLaterLabelHold", () => {
  const excluded: TriggerConditionSetting = {
    kind: "labels",
    value: excludeNames(["wip"]),
  };
  const included: TriggerConditionSetting = {
    kind: "labels",
    value: includeNames(["needs-brief"]),
  };
  const ready: TriggerConditionSetting = {
    kind: "ready-for-review",
    value: true,
  };
  const large: TriggerConditionSetting = {
    kind: "size",
    value: { "changed-lines": { min: 500 } },
  };
  const paths: TriggerConditionSetting = {
    kind: "paths",
    value: includeNames(["src/payments/**"]),
  };

  function makeAnyGroup(
    ...settings: readonly TriggerConditionSetting[]
  ): EffectiveTriggerConditions {
    const any = settings.map((setting) => ({
      setting,
      setBy: "repo" as const,
    }));
    return { all: [], any };
  }

  it.each<[string, EffectiveTriggerConditions, boolean]>([
    ["an exclude list", makeEffective(excluded), true],
    ["an include list alone", makeEffective(included), false],
    ["no labels condition", makeEffective(ready), false],
    ["an any group only the labels meet", makeAnyGroup(excluded, large), true],
    ["an any group another member meets", makeAnyGroup(excluded, ready), false],
  ])("judges %s", (_, effective, expected) => {
    const facts = makeFacts({ labels: ["needs-brief"] });

    expect(canLaterLabelHold(effective, facts)).toBe(expected);
  });

  it("does not count unread paths as a met member of the any group", () => {
    const effective = makeAnyGroup(excluded, paths);
    const unread = makeFacts({ changedPaths: undefined });
    const stamps = { pathsMetDigest: digestIncluded("src/payments/**") };

    expect(canLaterLabelHold(effective, unread)).toBe(true);
    expect(canLaterLabelHold(effective, { ...unread, stamps })).toBe(false);
  });
});

describe("awaitsStatusCheck", () => {
  const ci: UnmetPlainCondition = {
    kind: "ci",
    setBy: "repo",
    failed: [],
    running: ["build"],
    missing: [],
    permissionMissing: false,
  };
  const bot: UnmetPlainCondition = {
    kind: "bots",
    setBy: "repo",
    bot: "coderabbit",
    verdict: "finished",
    state: "running",
  };
  const labels: UnmetPlainCondition = {
    kind: "labels",
    setBy: "repo",
    labels: ["needs-brief"],
  };

  it.each<[string, readonly UnmetCondition[], boolean]>([
    ["a ci item", [ci], true],
    ["a bots item beside another", [labels, bot], true],
    [
      "an any group with a ci member",
      [{ kind: "any", conditions: [labels, ci] }],
      true,
    ],
    [
      "an any group without one",
      [{ kind: "any", conditions: [labels] }],
      false,
    ],
    ["a labels item alone", [labels], false],
    ["no unmet item", [], false],
  ])("judges %s", (_, unmet, expected) => {
    expect(awaitsStatusCheck(unmet)).toBe(expected);
  });
});

describe("isVerdictOnPaths", () => {
  const paths: TriggerConditionSetting = {
    kind: "paths",
    value: includeNames(["src/payments/**"]),
  };
  const labels: TriggerConditionSetting = {
    kind: "labels",
    value: includeNames(["needs-brief"]),
  };
  const unread: ConditionFacts = { ...BASE_FACTS, changedPaths: undefined };

  it("is false with no paths condition", () => {
    expect(isVerdictOnPaths(makeEffective(labels), unread)).toBe(false);
  });

  it("is true for a paths condition when the rest pass", () => {
    const effective: EffectiveTriggerConditions = {
      all: [
        { setting: paths, setBy: "repo" },
        { setting: labels, setBy: "repo" },
      ],
      any: [],
    };

    const verdictOnPaths = isVerdictOnPaths(effective, {
      ...unread,
      labels: ["needs-brief"],
    });

    expect(verdictOnPaths).toBe(true);
  });

  it("is false while another plain condition is unmet", () => {
    const effective: EffectiveTriggerConditions = {
      all: [
        { setting: paths, setBy: "repo" },
        { setting: labels, setBy: "repo" },
      ],
      any: [],
    };

    expect(isVerdictOnPaths(effective, unread)).toBe(false);
  });

  it("is false once another member of its any group is met", () => {
    const effective: EffectiveTriggerConditions = {
      all: [],
      any: [
        { setting: paths, setBy: "repo" },
        { setting: labels, setBy: "repo" },
      ],
    };

    const verdictOnPaths = isVerdictOnPaths(effective, {
      ...unread,
      labels: ["needs-brief"],
    });

    expect(verdictOnPaths).toBe(false);
  });

  it("is false for a paths condition its stamp already meets", () => {
    const verdictOnPaths = isVerdictOnPaths(makeEffective(paths), {
      ...unread,
      stamps: {
        pathsMetDigest: digestIncluded("src/payments/**"),
      },
    });

    expect(verdictOnPaths).toBe(false);
  });

  it("is false once a stamped member of its any group is met", () => {
    const effective: EffectiveTriggerConditions = {
      all: [],
      any: [
        { setting: paths, setBy: "repo" },
        { setting: { kind: "review-requested", value: true }, setBy: "repo" },
      ],
    };

    const verdictOnPaths = isVerdictOnPaths(effective, {
      ...unread,
      stamps: { reviewRequestedMetAt: new Date() },
    });

    expect(verdictOnPaths).toBe(false);
  });

  it("is true while no other member of its any group is met", () => {
    const effective: EffectiveTriggerConditions = {
      all: [],
      any: [
        { setting: paths, setBy: "repo" },
        { setting: labels, setBy: "repo" },
      ],
    };

    expect(isVerdictOnPaths(effective, unread)).toBe(true);
  });

  it("is false while an any group without paths holds the head", () => {
    const effective: EffectiveTriggerConditions = {
      all: [{ setting: paths, setBy: "repo" }],
      any: [
        { setting: labels, setBy: "repo" },
        {
          setting: { kind: "title-keywords", value: includeNames(["wip"]) },
          setBy: "repo",
        },
      ],
    };

    expect(isVerdictOnPaths(effective, unread)).toBe(false);
  });

  it("is false while a failing ci member leaves its any group unmet", () => {
    const effective: EffectiveTriggerConditions = {
      all: [{ setting: paths, setBy: "repo" }],
      any: [
        { setting: labels, setBy: "repo" },
        {
          setting: { kind: "ci", value: { mode: "named", checks: ["build"] } },
          setBy: "repo",
        },
      ],
    };
    const failingBuild: HeadReports = {
      ...NO_REPORTS,
      checkRuns: [makeRun({ name: "build", conclusion: "failure" })],
    };

    const verdictOnPaths = isVerdictOnPaths(effective, {
      ...unread,
      reports: failingBuild,
    });

    expect(verdictOnPaths).toBe(false);
  });

  it("is true while a met ci member keeps its any group open", () => {
    const effective: EffectiveTriggerConditions = {
      all: [{ setting: paths, setBy: "repo" }],
      any: [
        { setting: labels, setBy: "repo" },
        {
          setting: { kind: "ci", value: { mode: "required" } },
          setBy: "repo",
        },
      ],
    };

    expect(isVerdictOnPaths(effective, unread)).toBe(true);
  });
});

describe("evaluateTriggerConditions, any group", () => {
  it("passes when one member is met", () => {
    const effective: EffectiveTriggerConditions = {
      all: [],
      any: [
        {
          setting: { kind: "labels", value: includeNames(["large"]) },
          setBy: "repo",
        },
        { setting: { kind: "review-requested", value: true }, setBy: "repo" },
      ],
    };

    const unmet = evaluateTriggerConditions(
      effective,
      makeFacts({ pendingReviewRequests: 1 }),
    );

    expect(unmet).toEqual([]);
  });
});

describe("evaluateTriggerConditions, any group of paths and more", () => {
  const pathsOrLabels: EffectiveTriggerConditions = {
    all: [],
    any: [
      {
        setting: { kind: "paths", value: includeNames(["src/payments/**"]) },
        setBy: "repo",
      },
      {
        setting: { kind: "labels", value: includeNames(["needs-brief"]) },
        setBy: "repo",
      },
    ],
  };

  it("passes on a matching path alone", () => {
    const facts = makeFacts({ changedPaths: ["src/payments/refund.ts"] });
    const unmet = evaluateTriggerConditions(
      pathsOrLabels,
      addPathsMatch(pathsOrLabels, facts),
    );

    expect(unmet).toEqual([]);
  });

  it("passes on the label alone when no path matches", () => {
    const unmet = evaluateTriggerConditions(
      pathsOrLabels,
      makeFacts({ labels: ["needs-brief"] }),
    );

    expect(unmet).toEqual([]);
  });

  it("holds with every member's unmet item when none passes", () => {
    const unmet = evaluateTriggerConditions(pathsOrLabels, makeFacts());

    expect(unmet).toEqual([
      {
        kind: "any",
        conditions: [
          { kind: "paths", setBy: "repo", paths: ["src/payments/**"] },
          { kind: "labels", setBy: "repo", labels: ["needs-brief"] },
        ],
      },
    ]);
  });

  it("lists unmet plain conditions first and the unmet group last", () => {
    const effective: EffectiveTriggerConditions = {
      all: [
        {
          setting: { kind: "review-requested", value: true },
          setBy: "instance",
        },
      ],
      any: pathsOrLabels.any,
    };

    const unmet = evaluateTriggerConditions(effective, makeFacts());

    expect(unmet.map((item) => item.kind)).toEqual(["review-requested", "any"]);
  });

  it("still holds on an unmet plain condition when the group passes", () => {
    const effective: EffectiveTriggerConditions = {
      all: [
        {
          setting: { kind: "base-branches", value: includeNames(["main"]) },
          setBy: "repo",
        },
      ],
      any: pathsOrLabels.any,
    };

    const unmet = evaluateTriggerConditions(
      effective,
      makeFacts({ baseRef: "release", labels: ["needs-brief"] }),
    );

    expect(unmet.map((item) => item.kind)).toEqual(["base-branches"]);
  });
});

const APP_IDS = {
  unblocked: 166_219n,
  coderabbit: 347_564n,
  claude: 1_236_702n,
  greptile: 867_647n,
} as const;
const USER_IDS = {
  unblocked: 98_133_410n,
  coderabbit: 136_622_811n,
  claude: 209_825_114n,
  greptile: 165_735_046n,
  copilot: 175_728_472n,
} as const;
const ACTIONS_APP_ID = 15_368n;
const OLD_HEAD = "b".repeat(40);
const SEVERITY_TWO =
  'Two findings.\n<!-- bughunter-severity: {"nit":1,"normal":2,"pre_existing":0} -->';
const SEVERITY_ZERO =
  'Nits only.\n<!-- bughunter-severity: {"nit":3,"normal":0,"pre_existing":1} -->';

let nextRunId = 1n;

/** A completed run succeeds unless told otherwise; one still going has no conclusion. */
function makeRun(overrides: Partial<CheckRun> = {}): CheckRun {
  nextRunId += 1n;
  const run: Mutable<CheckRun> = {
    checkRunId: nextRunId,
    name: "build",
    appId: ACTIONS_APP_ID,
    completed: true,
    ...overrides,
  };
  if (run.completed && run.conclusion === undefined) {
    run.conclusion = "success";
  }
  return run;
}

function makeStatus(overrides: Partial<CommitStatus> = {}): CommitStatus {
  return { context: "build", state: "success", ...overrides };
}

function makeReview(overrides: Partial<SubmittedReview> = {}): SubmittedReview {
  return {
    reviewId: 1n,
    state: "COMMENTED",
    authorId: USER_IDS.copilot,
    commitId: HEAD,
    ...overrides,
  };
}

function makeReportFacts(
  reports: Partial<HeadReports>,
): Partial<ConditionFacts> {
  return { reports: { ...NO_REPORTS, ...reports } };
}

function evaluateBots(
  value: Partial<
    Record<keyof typeof USER_IDS, "finished" | "approved" | "clean">
  >,
  reports: Partial<HeadReports>,
) {
  return evaluateOne({ kind: "bots", value }, makeReportFacts(reports));
}

describe("evaluateTriggerConditions, bots finished", () => {
  it.each([
    ["coderabbit", "success"],
    ["claude", "neutral"],
    ["claude", "skipped"],
    ["greptile", "failure"],
    ["unblocked", "cancelled"],
  ] as const)("releases %s on its completed run, %s", (bot, conclusion) => {
    const run = makeRun({ name: "anything", appId: APP_IDS[bot], conclusion });

    expect(evaluateBots({ [bot]: "finished" }, { checkRuns: [run] })).toEqual(
      [],
    );
  });

  it.each(["success", "failure", "error"] as const)(
    "releases unblocked on its %s status",
    (state) => {
      const status = makeStatus({
        context: "Unblocked Review",
        state,
        creatorId: USER_IDS.unblocked,
      });

      expect(
        evaluateBots({ unblocked: "finished" }, { statuses: [status] }),
      ).toEqual([]);
    },
  );

  it("releases copilot on its commented review of the head", () => {
    const unmet = evaluateBots(
      { copilot: "finished" },
      { reviews: [makeReview()] },
    );

    expect(unmet).toEqual([]);
  });

  it("holds a bot with nothing on the head as not started", () => {
    expect(evaluateBots({ coderabbit: "finished" }, {})).toEqual([
      {
        kind: "bots",
        setBy: "repo",
        bot: "coderabbit",
        verdict: "finished",
        state: "not-started",
      },
    ]);
  });

  it("ignores a run under the bot's name from another app", () => {
    const spoof = makeRun({ name: "CodeRabbit", appId: ACTIONS_APP_ID });

    const unmet = evaluateBots(
      { coderabbit: "finished" },
      { checkRuns: [spoof] },
    );

    expect(unmet).toMatchObject([{ bot: "coderabbit", state: "not-started" }]);
  });

  it("ignores a status under the bot's context from another account", () => {
    const spoof = makeStatus({ context: "Unblocked Review", creatorId: 42n });

    const unmet = evaluateBots(
      { unblocked: "finished" },
      { statuses: [spoof] },
    );

    expect(unmet).toMatchObject([{ bot: "unblocked", state: "not-started" }]);
  });

  it("ignores a review the bot left on an earlier head", () => {
    const stale = makeReview({ commitId: OLD_HEAD });

    const unmet = evaluateBots({ copilot: "finished" }, { reviews: [stale] });

    expect(unmet).toMatchObject([{ bot: "copilot", state: "not-started" }]);
  });

  it("holds a bot whose run is in progress as running", () => {
    const run = makeRun({ appId: APP_IDS.greptile, completed: false });

    const unmet = evaluateBots({ greptile: "finished" }, { checkRuns: [run] });

    expect(unmet).toMatchObject([{ bot: "greptile", state: "running" }]);
  });

  it("holds a bot whose status is pending as running", () => {
    const status = makeStatus({
      state: "pending",
      creatorId: USER_IDS.unblocked,
    });

    const unmet = evaluateBots(
      { unblocked: "finished" },
      { statuses: [status] },
    );

    expect(unmet).toMatchObject([{ bot: "unblocked", state: "running" }]);
  });

  it("releases a bot with a completed run beside a newer pending one", () => {
    const runs = [
      makeRun({ appId: APP_IDS.coderabbit }),
      makeRun({ appId: APP_IDS.coderabbit, completed: false }),
    ];

    expect(
      evaluateBots({ coderabbit: "finished" }, { checkRuns: runs }),
    ).toEqual([]);
  });

  it.each(["unblocked", "coderabbit", "claude", "greptile"] as const)(
    "holds %s as permission missing when the run read is refused",
    (bot) => {
      const unmet = evaluateBots(
        { [bot]: "finished" },
        { checkRunsForbidden: true },
      );

      expect(unmet).toMatchObject([{ bot, state: "permission-missing" }]);
    },
  );

  it("holds unblocked as permission missing when statuses are refused", () => {
    const unmet = evaluateBots(
      { unblocked: "finished" },
      { statusesForbidden: true },
    );

    expect(unmet).toMatchObject([{ state: "permission-missing" }]);
  });

  it("checks copilot normally when the status reads are refused", () => {
    const unmet = evaluateBots(
      { copilot: "finished" },
      { checkRunsForbidden: true, statusesForbidden: true },
    );

    expect(unmet).toMatchObject([{ bot: "copilot", state: "not-started" }]);
  });

  it("emits one item per unmet bot in the order the setting lists", () => {
    const unmet = evaluateBots(
      { greptile: "finished", copilot: "finished", coderabbit: "finished" },
      { reviews: [makeReview()] },
    );

    expect(unmet.map((item) => "bot" in item && item.bot)).toEqual([
      "greptile",
      "coderabbit",
    ]);
  });
});

describe("evaluateTriggerConditions, bots approved", () => {
  function makeCodeRabbitReview(
    overrides: Partial<SubmittedReview>,
  ): SubmittedReview {
    return makeReview({ authorId: USER_IDS.coderabbit, ...overrides });
  }

  it("passes when the bot's latest review on the head approves", () => {
    const reviews = [
      makeCodeRabbitReview({ reviewId: 1n, state: "CHANGES_REQUESTED" }),
      makeCodeRabbitReview({ reviewId: 2n, state: "APPROVED" }),
    ];

    expect(evaluateBots({ coderabbit: "approved" }, { reviews })).toEqual([]);
  });

  it("keeps an approval a later comment follows", () => {
    const reviews = [
      makeCodeRabbitReview({ reviewId: 1n, state: "APPROVED" }),
      makeCodeRabbitReview({ reviewId: 2n, state: "COMMENTED" }),
    ];

    expect(evaluateBots({ coderabbit: "approved" }, { reviews })).toEqual([]);
  });

  it("holds when a later review replaced the approval", () => {
    const reviews = [
      makeCodeRabbitReview({ reviewId: 1n, state: "APPROVED" }),
      makeCodeRabbitReview({ reviewId: 2n, state: "CHANGES_REQUESTED" }),
      makeCodeRabbitReview({ reviewId: 3n, state: "COMMENTED" }),
    ];

    const unmet = evaluateBots({ coderabbit: "approved" }, { reviews });

    expect(unmet).toEqual([
      {
        kind: "bots",
        setBy: "repo",
        bot: "coderabbit",
        verdict: "approved",
        state: "not-approved",
      },
    ]);
  });

  it("holds when the bot's approval was dismissed", () => {
    const reviews = [makeCodeRabbitReview({ state: "DISMISSED" })];

    const unmet = evaluateBots({ coderabbit: "approved" }, { reviews });

    expect(unmet).toMatchObject([{ state: "not-approved" }]);
  });

  it("never revives an approval a later dismissed review followed", () => {
    const reviews = [
      makeCodeRabbitReview({ reviewId: 1n, state: "APPROVED" }),
      makeCodeRabbitReview({ reviewId: 2n, state: "DISMISSED" }),
      makeCodeRabbitReview({ reviewId: 3n, state: "COMMENTED" }),
    ];

    const unmet = evaluateBots({ coderabbit: "approved" }, { reviews });

    expect(unmet).toMatchObject([{ state: "not-approved" }]);
  });

  it("holds a bot that finished its run without approving", () => {
    const run = makeRun({ appId: APP_IDS.coderabbit });

    const unmet = evaluateBots(
      { coderabbit: "approved" },
      { checkRuns: [run] },
    );

    expect(unmet).toMatchObject([{ bot: "coderabbit", state: "not-approved" }]);
  });

  it("ignores an approval of an earlier head", () => {
    const run = makeRun({ appId: APP_IDS.unblocked });
    const stale = makeReview({
      state: "APPROVED",
      authorId: USER_IDS.unblocked,
      commitId: OLD_HEAD,
    });

    const unmet = evaluateBots(
      { unblocked: "approved" },
      { checkRuns: [run], reviews: [stale] },
    );

    expect(unmet).toMatchObject([{ state: "not-approved" }]);
  });

  it("holds an unfinished bot by its progress, not its approval", () => {
    expect(evaluateBots({ greptile: "approved" }, {})).toMatchObject([
      { state: "not-started" },
    ]);
  });
});

function makeClaudeRun(overrides: Partial<CheckRun> = {}): CheckRun {
  return makeRun({
    name: "Claude Code Review",
    appId: APP_IDS.claude,
    conclusion: "neutral",
    ...overrides,
  });
}

describe("evaluateTriggerConditions, bots clean", () => {
  it("passes on Claude's no-issues title", () => {
    const run = makeClaudeRun({ title: "Code review found no issues" });

    expect(evaluateBots({ claude: "clean" }, { checkRuns: [run] })).toEqual([]);
  });

  it("passes when the severity line counts no normal findings", () => {
    const run = makeClaudeRun({
      title: "Code review found 3 nits",
      text: SEVERITY_ZERO,
    });

    expect(evaluateBots({ claude: "clean" }, { checkRuns: [run] })).toEqual([]);
  });

  it("holds with the normal finding count from the severity line", () => {
    const run = makeClaudeRun({
      title: "Code review found 2 issues",
      text: SEVERITY_TWO,
    });

    const unmet = evaluateBots({ claude: "clean" }, { checkRuns: [run] });

    expect(unmet).toEqual([
      {
        kind: "bots",
        setBy: "repo",
        bot: "claude",
        verdict: "clean",
        state: "issues",
        issues: 2,
      },
    ]);
  });

  it.each([
    [
      "a missing severity line",
      makeClaudeRun({ title: "Code review not repeated" }),
    ],
    ["a skipped run", makeClaudeRun({ conclusion: "skipped" })],
    [
      "an unreadable severity line",
      makeClaudeRun({ text: "<!-- bughunter-severity: {normal: 0} -->" }),
    ],
    [
      "a severity line above the last line",
      makeClaudeRun({ text: `${SEVERITY_ZERO}\nMore text after it.` }),
    ],
  ])("holds as no verdict on %s", (_, run) => {
    const unmet = evaluateBots({ claude: "clean" }, { checkRuns: [run] });

    expect(unmet).toMatchObject([{ state: "no-verdict" }]);
  });

  it("reads the latest completed run, not an earlier clean one", () => {
    const runs = [
      makeClaudeRun({ title: "Code review found no issues" }),
      makeClaudeRun({ text: SEVERITY_TWO }),
    ];

    const unmet = evaluateBots({ claude: "clean" }, { checkRuns: runs });

    expect(unmet).toMatchObject([{ state: "issues", issues: 2 }]);
  });

  it("holds as permission missing when only its review shows", () => {
    const review = makeReview({ authorId: USER_IDS.claude });

    const unmet = evaluateBots(
      { claude: "clean" },
      { reviews: [review], checkRunsForbidden: true },
    );

    expect(unmet).toMatchObject([{ state: "permission-missing" }]);
  });

  it("holds as running while a rerun follows a clean run", () => {
    const runs = [
      makeClaudeRun({ title: "Code review found no issues" }),
      makeClaudeRun({ completed: false }),
    ];

    const unmet = evaluateBots({ claude: "clean" }, { checkRuns: runs });

    expect(unmet).toMatchObject([{ state: "running" }]);
  });

  it("holds as running while a rerun follows a run with issues", () => {
    const runs = [
      makeClaudeRun({ text: SEVERITY_TWO }),
      makeClaudeRun({ completed: false }),
    ];

    const unmet = evaluateBots({ claude: "clean" }, { checkRuns: runs });

    expect(unmet).toEqual([
      {
        kind: "bots",
        setBy: "repo",
        bot: "claude",
        verdict: "clean",
        state: "running",
      },
    ]);
  });

  it("reads Claude's run normally when only statuses are refused", () => {
    const run = makeClaudeRun({ title: "Code review found no issues" });

    const unmet = evaluateBots(
      { claude: "clean" },
      { checkRuns: [run], statusesForbidden: true },
    );

    expect(unmet).toEqual([]);
  });

  it("holds as not started when only statuses are refused and no run came", () => {
    const unmet = evaluateBots(
      { claude: "clean" },
      { statusesForbidden: true },
    );

    expect(unmet).toMatchObject([{ state: "not-started" }]);
  });

  it("holds as running while Claude's only run is in progress", () => {
    const run = makeClaudeRun({ completed: false });

    const unmet = evaluateBots({ claude: "clean" }, { checkRuns: [run] });

    expect(unmet).toMatchObject([{ state: "running" }]);
  });
});

function evaluateCi(
  value: { mode: "required" } | { mode: "named"; checks: string[] },
  reports: Partial<HeadReports>,
) {
  return evaluateOne({ kind: "ci", value }, makeReportFacts(reports));
}

const REQUIRED = { mode: "required" } as const;

function makeRequiredChecks(...contexts: string[]): RequiredStatusCheck[] {
  return contexts.map((context) => ({ context }));
}

const PINNED_BUILD: RequiredStatusCheck = {
  context: "build",
  appId: ACTIONS_APP_ID,
};

describe("evaluateTriggerConditions, ci", () => {
  it("passes an empty required set", () => {
    expect(evaluateCi(REQUIRED, { requiredChecks: [] })).toEqual([]);
  });

  it("passes when every required check's latest run succeeded", () => {
    const runs = [makeRun({ name: "build" }), makeRun({ name: "lint" })];

    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: makeRequiredChecks("build", "lint"),
      checkRuns: runs,
    });

    expect(unmet).toEqual([]);
  });

  it.each(["neutral", "skipped"])("passes a %s conclusion", (conclusion) => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: makeRequiredChecks("build"),
      checkRuns: [makeRun({ conclusion })],
    });

    expect(unmet).toEqual([]);
  });

  it("passes a failed run a later rerun succeeded", () => {
    const runs = [makeRun({ conclusion: "failure" }), makeRun()];

    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: makeRequiredChecks("build"),
      checkRuns: runs,
    });

    expect(unmet).toEqual([]);
  });

  it("fails a passed run a later rerun failed", () => {
    const runs = [makeRun(), makeRun({ conclusion: "timed_out" })];

    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: makeRequiredChecks("build"),
      checkRuns: runs,
    });

    expect(unmet).toMatchObject([{ failed: ["build"] }]);
  });

  it("lists failed, running and missing checks apart", () => {
    const runs = [
      makeRun({ name: "build", conclusion: "cancelled" }),
      makeRun({ name: "lint", completed: false }),
      makeRun({ name: "test" }),
    ];

    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: makeRequiredChecks("build", "lint", "test", "e2e"),
      checkRuns: runs,
    });

    expect(unmet).toEqual([
      {
        kind: "ci",
        setBy: "repo",
        failed: ["build"],
        running: ["lint"],
        missing: ["e2e"],
        permissionMissing: false,
      },
    ]);
  });

  it("reads a status by its latest state, newest first", () => {
    const statuses = [
      makeStatus({ context: "deploy", state: "pending" }),
      makeStatus({ context: "deploy", state: "failure" }),
      makeStatus({ context: "docs", state: "error" }),
    ];

    const unmet = evaluateCi(
      { mode: "named", checks: ["deploy", "docs"] },
      { statuses },
    );

    expect(unmet).toMatchObject([{ failed: ["docs"], running: ["deploy"] }]);
  });

  it("matches a named check by run name or status context", () => {
    const unmet = evaluateCi(
      { mode: "named", checks: ["build", "deploy"] },
      {
        checkRuns: [makeRun({ name: "build" })],
        statuses: [makeStatus({ context: "deploy" })],
      },
    );

    expect(unmet).toEqual([]);
  });

  it("fails a name whose run passed but whose status failed", () => {
    const unmet = evaluateCi(
      { mode: "named", checks: ["build"] },
      {
        checkRuns: [makeRun()],
        statuses: [makeStatus({ state: "failure" })],
      },
    );

    expect(unmet).toMatchObject([{ failed: ["build"] }]);
  });

  it("names the missing permission when a read was refused", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: makeRequiredChecks("build"),
      checkRunsForbidden: true,
    });

    expect(unmet).toEqual([
      {
        kind: "ci",
        setBy: "repo",
        failed: [],
        running: [],
        missing: ["build"],
        permissionMissing: true,
      },
    ]);
  });

  it("holds a name passing on one source when the other was refused", () => {
    const unmet = evaluateCi(
      { mode: "named", checks: ["deploy"] },
      {
        statuses: [makeStatus({ context: "deploy" })],
        checkRunsForbidden: true,
      },
    );

    expect(unmet).toEqual([
      {
        kind: "ci",
        setBy: "repo",
        failed: [],
        running: [],
        missing: ["deploy"],
        permissionMissing: true,
      },
    ]);
  });

  it("keeps a failure read on one source when the other was refused", () => {
    const unmet = evaluateCi(
      { mode: "named", checks: ["build"] },
      {
        checkRuns: [makeRun({ conclusion: "failure" })],
        statusesForbidden: true,
      },
    );

    expect(unmet).toMatchObject([
      { failed: ["build"], missing: [], permissionMissing: false },
    ]);
  });

  it("names no missing permission when a refusal decided no name", () => {
    const unmet = evaluateCi(
      { mode: "named", checks: ["build", "lint"] },
      {
        checkRuns: [
          makeRun({ name: "build", conclusion: "failure" }),
          makeRun({ name: "lint", completed: false }),
        ],
        statusesForbidden: true,
      },
    );

    expect(unmet).toMatchObject([
      { failed: ["build"], running: ["lint"], permissionMissing: false },
    ]);
  });
});

describe("evaluateTriggerConditions, ci pinned to an App", () => {
  it("holds on the pinned run, not a passing status of the name", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      checkRuns: [makeRun({ completed: false })],
      statuses: [makeStatus()],
    });

    expect(unmet).toMatchObject([{ running: ["build"] }]);
  });

  it("waits on a running pinned run while statuses are refused", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      checkRuns: [makeRun({ completed: false })],
      statusesForbidden: true,
    });

    expect(unmet).toEqual([
      {
        kind: "ci",
        setBy: "repo",
        failed: [],
        running: ["build"],
        missing: [],
        permissionMissing: false,
      },
    ]);
    expect(unmet.every(isWaitingCondition)).toBe(true);
  });

  it("fails on a failed pinned run while statuses are refused", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      checkRuns: [makeRun({ conclusion: "failure" })],
      statusesForbidden: true,
    });

    expect(unmet).toMatchObject([
      { failed: ["build"], missing: [], permissionMissing: false },
    ]);
  });

  it("passes on the pinned run beside a failing status of the name", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      checkRuns: [makeRun()],
      statuses: [makeStatus({ state: "failure" })],
    });

    expect(unmet).toEqual([]);
  });

  it("ignores another App's run under the pinned name", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      checkRuns: [makeRun({ appId: APP_IDS.greptile })],
    });

    expect(unmet).toMatchObject([{ missing: ["build"] }]);
  });

  it("reads the pinned App's latest run past another App's rerun", () => {
    const runs = [
      makeRun({ conclusion: "failure" }),
      makeRun({ appId: APP_IDS.greptile }),
    ];

    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      checkRuns: runs,
    });

    expect(unmet).toMatchObject([{ failed: ["build"] }]);
  });

  it("passes a pinned run while only the status read is refused", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      checkRuns: [makeRun()],
      statusesForbidden: true,
    });

    expect(unmet).toEqual([]);
  });

  it("passes a pinned name on a success status a bot posted", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      statuses: [makeStatus({ creatorType: "Bot" })],
    });

    expect(unmet).toEqual([]);
  });

  it("reads a bot's latest status under a pinned name", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      statuses: [
        makeStatus({ state: "failure", creatorType: "User" }),
        makeStatus({ state: "pending", creatorType: "Bot" }),
        makeStatus({ creatorType: "Bot" }),
      ],
    });

    expect(unmet).toMatchObject([{ running: ["build"] }]);
  });

  it("passes the pinned run over another bot's failing status", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      checkRuns: [makeRun()],
      statuses: [makeStatus({ state: "failure", creatorType: "Bot" })],
    });

    expect(unmet).toEqual([]);
  });

  it("holds a running pinned run over another bot's passing status", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      checkRuns: [makeRun({ completed: false })],
      statuses: [makeStatus({ creatorType: "Bot" })],
    });

    expect(unmet).toMatchObject([{ running: ["build"] }]);
  });

  it("never passes a pinned name on a status a user posted", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      statuses: [makeStatus({ creatorType: "User" })],
    });

    expect(unmet).toMatchObject([{ missing: ["build"] }]);
  });

  it("holds a pinned name with no run as missing while statuses are refused", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      statusesForbidden: true,
    });

    expect(unmet).toEqual([
      {
        kind: "ci",
        setBy: "repo",
        failed: [],
        running: [],
        missing: ["build"],
        permissionMissing: true,
      },
    ]);
  });

  it("holds a pinned name as missing when the run read was refused", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD],
      statuses: [makeStatus()],
      checkRunsForbidden: true,
    });

    expect(unmet).toMatchObject([
      { missing: ["build"], permissionMissing: true },
    ]);
  });

  it("counts a status for the same name when it is not pinned", () => {
    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: makeRequiredChecks("build"),
      checkRuns: [makeRun()],
      statuses: [makeStatus({ state: "failure" })],
    });

    expect(unmet).toMatchObject([{ failed: ["build"] }]);
  });

  it("lists a name two rulesets pin apart once, as its worst outcome", () => {
    const pinnedToGreptile = { context: "build", appId: APP_IDS.greptile };
    const runs = [
      makeRun({ conclusion: "failure" }),
      makeRun({ appId: APP_IDS.greptile, completed: false }),
    ];

    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [pinnedToGreptile, PINNED_BUILD],
      checkRuns: runs,
    });

    expect(unmet).toMatchObject([
      { failed: ["build"], running: [], missing: [] },
    ]);
  });

  it("lists a name missing under one ruleset over running under another", () => {
    const pinnedToGreptile = { context: "build", appId: APP_IDS.greptile };

    const unmet = evaluateCi(REQUIRED, {
      requiredChecks: [PINNED_BUILD, pinnedToGreptile],
      checkRuns: [makeRun({ completed: false })],
    });

    expect(unmet).toMatchObject([
      { failed: [], running: [], missing: ["build"] },
    ]);
  });
});
