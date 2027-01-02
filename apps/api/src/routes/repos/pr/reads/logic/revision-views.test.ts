import {
  isBriefRowId,
  isPullRequestRowId,
  type BriefSpanRow,
  type ComparisonCertificate,
} from "persistence";
import { describe, expect, it } from "vitest";
import { spanKey } from "./revision-comparisons";
import { buildRevisionViews, type RevisionViewContext } from "./revision-views";

function brief(
  headIndex: number,
  headSha: string,
  baseSha = "b0",
): BriefSpanRow {
  const id = BigInt(headIndex + 1);
  if (!isBriefRowId(id)) {
    throw new Error("unbrandable fixture id");
  }
  return {
    id,
    headIndex,
    headSha,
    baseSha,
    createdAt: new Date("2026-08-01T00:00:00Z"),
  };
}

function stubCertificate(
  baselineSha: string,
  headSha: string,
  changes: Partial<ComparisonCertificate> = {},
): ComparisonCertificate {
  const pullRequestId = 1n;
  if (!isPullRequestRowId(pullRequestId)) {
    throw new Error("unbrandable fixture id");
  }
  return {
    pullRequestId,
    baselineSha,
    headSha,
    prevBaseSha: "b0",
    newBaseSha: "b0",
    marksDigest: "marks",
    narrativeDigest: null,
    narrativeBriefId: null,
    narrativeUnchanged: null,
    deltaDigest: null,
    deltaSkipped: null,
    deltaUnchanged: null,
    ...changes,
  };
}

const BRIEFS = [brief(0, "h0"), brief(1, "h1"), brief(2, "h1"), brief(3, "h3")];

function stubContext(
  changes: Partial<RevisionViewContext> = {},
): RevisionViewContext {
  return {
    briefs: BRIEFS,
    certificates: new Map(),
    checkpoint: undefined,
    currentHeadSha: "h3",
    currentBaseSha: "b0",
    skippedDeltas: new Set(),
    skippedNarratives: new Set(),
    generatedAtByHead: new Map(),
    latestBriefPending: false,
    ...changes,
  };
}

function readComparisons(
  headIndex: number,
  changes: Partial<RevisionViewContext>,
) {
  const views = buildRevisionViews(stubContext(changes));
  return views.find((view) => view.headIndex === headIndex)?.comparisons;
}

const NOTHING_SKIPPED: ReadonlySet<string> = new Set();

describe("the comparison with the previous brief", () => {
  it("uses the latest earlier distinct head on each retarget", () => {
    const views = buildRevisionViews(stubContext());
    expect(
      views.map((view) => view.comparisons.previousBrief?.baselineIndex),
    ).toEqual([undefined, 0, 0, 2]);
  });

  it.each([
    ["lost its marks", false, NOTHING_SKIPPED, "baseline-unavailable"],
    ["is still generating", true, NOTHING_SKIPPED, "pending"],
    ["was refused", true, new Set([spanKey("h1", "h3")]), "span-too-large"],
  ])(
    "says why when the span %s",
    (_name, latestBriefPending, skippedNarratives, unavailable) => {
      const context = { latestBriefPending, skippedNarratives };
      expect(readComparisons(3, context)?.previousBrief).toEqual({
        baselineSha: "h1",
        baselineIndex: 2,
        unavailable,
      });
    },
  );

  it.each([
    ["no narrative", {}, { narrativeAvailable: false }],
    ["its narrative", { narrativeBriefId: 2n }, { narrativeAvailable: true }],
    [
      "another brief's narrative",
      { narrativeBriefId: 9n, narrativeUnchanged: true },
      { narrativeAvailable: false },
    ],
    [
      "the no-change record",
      { narrativeBriefId: 2n, narrativeUnchanged: true },
      { narrativeAvailable: true, unchanged: true },
    ],
  ])("offers a marked span with %s", (_name, stored, offered) => {
    const narrativeDigest = "narrativeBriefId" in stored ? "narrative" : null;
    const row = stubCertificate("h0", "h1", {
      ...stored,
      narrativeDigest,
    } as Partial<ComparisonCertificate>);
    const certificates = new Map([["h1", [row]]]);
    expect(readComparisons(1, { certificates })?.previousBrief).toEqual({
      baselineSha: "h0",
      baselineIndex: 0,
      spanSelection: expect.stringMatching(/^span-/),
      selection: expect.stringMatching(/^narrative-/),
      ...offered,
    });
  });
});

describe("the comparison with the last review", () => {
  const checkpoint = { lastSubmittedSha: "h1" };

  it.each([
    ["no checkpoint", undefined],
    ["a checkpoint on this head", { lastSubmittedSha: "h3" }],
  ])("is absent with %s", (_name, baseline) => {
    const comparisons = readComparisons(3, { checkpoint: baseline });
    expect(comparisons).not.toHaveProperty("lastReview");
  });

  it.each([
    ["lost its marks", false, NOTHING_SKIPPED, "baseline-unavailable"],
    ["is still generating", true, NOTHING_SKIPPED, "pending"],
    ["was refused", true, new Set([spanKey("h1", "h3")]), "span-too-large"],
  ])(
    "says why when the span %s",
    (_name, latestBriefPending, skippedDeltas, unavailable) => {
      const context = { checkpoint, latestBriefPending, skippedDeltas };
      expect(readComparisons(3, context)?.lastReview).toEqual({ unavailable });
    },
  );

  it.each([
    ["a delta", {}, { deltaAvailable: true }],
    [
      "a skip record",
      { deltaSkipped: true },
      { deltaAvailable: false, deltaSkipped: true },
    ],
    [
      "a no-change record",
      { deltaUnchanged: true },
      { deltaAvailable: false, deltaUnchanged: true },
    ],
  ])("offers a marked span with %s", (_name, stored, offered) => {
    const row = stubCertificate("h1", "h3", {
      deltaDigest: "delta",
      ...stored,
    });
    const certificates = new Map([["h3", [row]]]);
    expect(
      readComparisons(3, { checkpoint, certificates })?.lastReview,
    ).toEqual({
      baselineSha: "h1",
      baselineIndex: 2,
      spanSelection: expect.stringMatching(/^span-/),
      selection: expect.stringMatching(/^delta-/),
      ...offered,
    });
  });

  it("omits the index of a checkpoint that was never a briefed head", () => {
    const certificates = new Map([["h3", [stubCertificate("native", "h3")]]]);
    const native = { lastSubmittedSha: "native" };
    const comparisons = readComparisons(3, {
      checkpoint: native,
      certificates,
    });
    expect(comparisons?.lastReview).toMatchObject({ baselineSha: "native" });
    expect(comparisons?.lastReview).not.toHaveProperty("baselineIndex");
  });

  it("resolves a later Checkpoint only for the returning live revision", () => {
    const certificate = stubCertificate("review", "target", {
      prevBaseSha: "second",
      newBaseSha: "first",
      deltaDigest: "delta",
    });
    const context = stubContext({
      briefs: [
        brief(1, "review", "first"),
        brief(2, "target", "first"),
        brief(3, "review", "second"),
      ],
      certificates: new Map([["target", [certificate]]]),
      checkpoint: { lastSubmittedSha: "review" },
      currentHeadSha: "target",
      currentBaseSha: "first",
    });
    const sameBase = buildRevisionViews({
      ...context,
      currentHeadSha: "other",
      briefs: [brief(1, "target", "first"), brief(2, "review", "first")],
      certificates: new Map([
        ["target", [{ ...certificate, prevBaseSha: "first" }]],
      ]),
    });
    expect(sameBase[0]?.comparisons.lastReview).toEqual({
      unavailable: "baseline-unavailable",
    });
    const live = buildRevisionViews(context);
    expect(live[1]?.comparisons.lastReview).toMatchObject({
      baselineIndex: 3,
      deltaAvailable: true,
    });
    expect(live[1]?.comparisons.previousBrief).toMatchObject({
      unavailable: "baseline-unavailable",
    });
    for (const other of [
      { currentBaseSha: "second" },
      { currentHeadSha: "other" },
    ]) {
      const history = buildRevisionViews({ ...context, ...other });
      expect(history[1]?.comparisons.lastReview).toEqual({
        unavailable: "baseline-unavailable",
      });
    }
  });
});
