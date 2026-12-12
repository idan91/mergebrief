import { describe, expect, it } from "vitest";
import {
  GitHubApiErrorCodes,
  type GitHubCall,
  type GitHubCallFailure,
  type PullRequestInfo,
} from "github";
import {
  parseInstanceTriggerConditions,
  resolveEffectiveTriggerConditions,
  type EffectiveTriggerConditions,
} from "generators/trigger-conditions";
import { buildConditionFacts, readHeadReports } from "../src/head-reports";
import type { ConditionReads, HeadReportsRequest } from "../src/types";

const HEAD = "b".repeat(40);
const FORBIDDEN: GitHubCallFailure = {
  code: GitHubApiErrorCodes.FORBIDDEN,
  status: 403,
  message: "forbidden",
};
const UNAVAILABLE: GitHubCallFailure = {
  code: GitHubApiErrorCodes.REQUEST_FAILED,
  status: 503,
  message: "unavailable",
};
const REQUEST: HeadReportsRequest = {
  headSha: HEAD,
  baseRef: "main",
  pendingReviewRequests: 0,
  stamps: {},
};

interface RecordedReads {
  readonly reads: ConditionReads;
  readonly calls: string[];
}

function answer<Item>(items: Item[]): GitHubCall<Item[]> {
  return Promise.resolve({ ok: true, value: items });
}

function fail<Item>(error: GitHubCallFailure): GitHubCall<Item[]> {
  return Promise.resolve({ ok: false, error });
}

function stubReads(
  failures: Partial<Record<keyof ConditionReads, GitHubCallFailure>> = {},
): RecordedReads {
  const calls: string[] = [];
  function respond<Item>(name: keyof ConditionReads, items: Item[]) {
    calls.push(name);
    const failure = failures[name];
    return failure === undefined ? answer(items) : fail<Item>(failure);
  }
  return {
    calls,
    reads: {
      listCheckRuns: () =>
        respond("listCheckRuns", [
          { checkRunId: 1n, name: "build", completed: true },
        ]),
      listCommitStatuses: () => respond("listCommitStatuses", []),
      listSubmittedReviews: () => respond("listSubmittedReviews", []),
      listRequiredStatusChecks: () =>
        respond("listRequiredStatusChecks", [{ context: "build" }]),
    },
  };
}

function resolveInstance(raw: unknown): EffectiveTriggerConditions {
  const parsed = parseInstanceTriggerConditions(raw);
  if (!parsed.ok) {
    throw new Error("the fixture block does not parse");
  }
  return resolveEffectiveTriggerConditions(parsed.value, undefined);
}

describe("reading the head's reports", () => {
  it("reads nothing when no condition needs a report", async () => {
    const recorded = stubReads();

    const result = await readHeadReports(
      recorded.reads,
      resolveInstance({ readyForReview: "on" }),
      REQUEST,
    );

    expect(result.ok).toBe(true);
    expect(recorded.calls).toEqual([]);
  });

  it("reads runs, statuses and the ruleset for ci: required, not reviews", async () => {
    const recorded = stubReads();

    const result = await readHeadReports(
      recorded.reads,
      resolveInstance({ ci: "required" }),
      REQUEST,
    );

    expect(recorded.calls.toSorted()).toEqual([
      "listCheckRuns",
      "listCommitStatuses",
      "listRequiredStatusChecks",
    ]);
    expect(result.ok && result.value.requiredChecks).toEqual([
      { context: "build" },
    ]);
  });

  it("reads only the reviews for a bots condition naming Copilot alone", async () => {
    const recorded = stubReads();

    await readHeadReports(
      recorded.reads,
      resolveInstance({ bots: { copilot: "finished" } }),
      REQUEST,
    );

    expect(recorded.calls).toEqual(["listSubmittedReviews"]);
  });

  it("reads reviews for reviewRequested while no request or stamp meets it", async () => {
    const effective = resolveInstance({ reviewRequested: "on" });
    const unmet = stubReads();
    const pending = stubReads();
    const stamped = stubReads();

    await readHeadReports(unmet.reads, effective, REQUEST);
    await readHeadReports(pending.reads, effective, {
      ...REQUEST,
      pendingReviewRequests: 1,
    });
    await readHeadReports(stamped.reads, effective, {
      ...REQUEST,
      stamps: { reviewRequestedMetAt: new Date(0) },
    });

    expect(unmet.calls).toEqual(["listSubmittedReviews"]);
    expect(pending.calls).toEqual([]);
    expect(stamped.calls).toEqual([]);
  });

  it("marks a refused run or status read as the permission missing", async () => {
    const recorded = stubReads({
      listCheckRuns: FORBIDDEN,
      listCommitStatuses: FORBIDDEN,
    });

    const result = await readHeadReports(
      recorded.reads,
      resolveInstance({ ci: { checks: ["build"] } }),
      REQUEST,
    );

    expect(result).toMatchObject({
      ok: true,
      value: {
        checkRuns: [],
        checkRunsForbidden: true,
        statusesForbidden: true,
      },
    });
  });

  it("answers the first read that failed for any other failure", async () => {
    const runs = stubReads({ listCheckRuns: UNAVAILABLE });
    const reviews = stubReads({ listSubmittedReviews: UNAVAILABLE });
    const ruleset = stubReads({ listRequiredStatusChecks: UNAVAILABLE });
    const effective = resolveInstance({
      ci: "required",
      bots: { coderabbit: "finished" },
    });

    const results = await Promise.all([
      readHeadReports(runs.reads, effective, REQUEST),
      readHeadReports(reviews.reads, effective, REQUEST),
      readHeadReports(ruleset.reads, effective, REQUEST),
    ]);

    for (const result of results) {
      expect(result).toEqual({ ok: false, error: UNAVAILABLE });
    }
  });

  it("skips the ruleset read when GitHub named no base branch", async () => {
    const recorded = stubReads();

    await readHeadReports(recorded.reads, resolveInstance({ ci: "required" }), {
      ...REQUEST,
      baseRef: undefined,
    });

    expect(recorded.calls).not.toContain("listRequiredStatusChecks");
  });
});

describe("building the facts a check judges", () => {
  const prInfo = {
    headSha: HEAD,
    baseRef: "main",
    draft: true,
    title: "Add widgets",
    repoPrivate: true,
    labels: ["ready"],
    authorLogin: null,
    pendingReviewRequests: 2,
    additions: 30,
    deletions: 12,
  } as unknown as PullRequestInfo;
  const reports = {
    checkRuns: [],
    statuses: [],
    checkRunsForbidden: false,
    statusesForbidden: false,
    reviews: [],
    requiredChecks: [],
  };

  it("sums the changed lines and keeps the pull request's own facts", () => {
    const facts = buildConditionFacts(prInfo, {}, undefined, reports);

    expect(facts).toMatchObject({
      draft: true,
      baseRef: "main",
      authorLogin: undefined,
      pendingReviewRequests: 2,
      sizes: { "changed-lines": 42, additions: 30, deletions: 12 },
    });
    expect(facts.changedPaths).toBeUndefined();
  });

  it("lists each file's path and a rename's old path", () => {
    const facts = buildConditionFacts(
      prInfo,
      {},
      [
        { path: "src/a.ts", previousPath: "src/old.ts" },
        { path: "src/b.ts" },
      ] as never,
      reports,
    );

    expect(facts.changedPaths).toEqual(["src/a.ts", "src/b.ts"]);
    expect(facts.previousPaths).toEqual(["src/old.ts"]);
  });
});
