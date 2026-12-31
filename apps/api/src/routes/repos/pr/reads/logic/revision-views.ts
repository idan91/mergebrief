import type { Mutable } from "types/utils";
// Shapes one browsable revision entry from the pre-joined artifact listings,
// pure composition over the tested derivations in revision-comparisons.
import { buildSelection, matchesRevision } from "./comparison-selection";
import type { BriefSpanRow, ComparisonCertificate } from "persistence";
import type {
  AvailableLastReviewComparisonView,
  LastReviewComparisonView,
  PreviousBriefComparisonView,
  RevisionView,
} from "contract";
import {
  comparisonSpanSet,
  derivePreviousBriefComparison,
  deriveLastReviewComparison,
  type CheckpointBaseline,
  type DeltaSpanSets,
  type NarrativeSpanSets,
} from "./revision-comparisons";

export interface RevisionViewContext {
  readonly briefs: readonly BriefSpanRow[];
  readonly certificates: ReadonlyMap<string, readonly ComparisonCertificate[]>;
  readonly deltaSpans: DeltaSpanSets;
  readonly narrativeSpans: NarrativeSpanSets;
  readonly checkpoint: CheckpointBaseline | undefined;
  /** First-enqueue time per head; fallback is the artifact's own write time. */
  readonly generatedAtByHead: ReadonlyMap<string, Date>;
  readonly currentHeadSha: string;
  readonly currentBaseSha: string | null;
  /** The current head's brief generation is still running. */
  readonly latestBriefPending: boolean;
  readonly latestPendingProbe: (baselineSha: string) => Promise<boolean>;
}

export function buildRevisionViews(
  ctx: RevisionViewContext,
): Promise<RevisionView[]> {
  const checkpointSha = ctx.checkpoint?.lastSubmittedSha;
  const newestCheckpoint = ctx.briefs.findLast(
    (row) => row.headSha === checkpointSha,
  );
  let earlierCheckpoint: BriefSpanRow | undefined;
  let latest: BriefSpanRow | undefined;
  let previous: BriefSpanRow | undefined;
  const views = ctx.briefs.map((entry) => {
    if (entry.headSha !== latest?.headSha) {
      previous = latest;
    }
    const live =
      entry.headSha === ctx.currentHeadSha &&
      entry.baseSha === ctx.currentBaseSha;
    const checkpoint = live ? newestCheckpoint : earlierCheckpoint;
    const candidates = ctx.certificates.get(entry.headSha) ?? [];
    const previousRow = candidates.find(
      (row) => row.baselineSha === previous?.headSha,
    );
    const laterOnly =
      newestCheckpoint !== undefined && checkpoint === undefined;
    const reviewRow = laterOnly
      ? undefined
      : candidates.find((row) => row.baselineSha === checkpointSha);
    latest = entry;
    if (entry.headSha === checkpointSha) {
      earlierCheckpoint = entry;
    }
    return buildRevisionView(
      entry,
      ctx,
      previous,
      checkpoint,
      certifyRevision(previousRow, entry, previous),
      certifyRevision(reviewRow, entry, checkpoint),
    );
  });
  return Promise.all(views);
}

function certifyRevision(
  row: ComparisonCertificate | undefined,
  entry: BriefSpanRow,
  prior: BriefSpanRow | undefined,
) {
  if (!row) {
    return undefined;
  }
  if (!matchesRevision(row, entry, prior)) {
    return undefined;
  }
  return row;
}

async function buildRevisionView(
  entry: BriefSpanRow,
  ctx: RevisionViewContext,
  previous: BriefSpanRow | undefined,
  prior: BriefSpanRow | undefined,
  previousRow: ComparisonCertificate | undefined,
  reviewRow: ComparisonCertificate | undefined,
): Promise<RevisionView> {
  const isCurrentHead =
    entry.headSha === ctx.currentHeadSha &&
    entry.baseSha === ctx.currentBaseSha;

  const previousBrief = derivePreviousBriefComparison(
    entry,
    previous ? [previous] : [],
    comparisonSpanSet(previousRow ? [previousRow] : []),
    ctx.narrativeSpans,
    isCurrentHead && ctx.latestBriefPending,
  );
  const lastReview = await deriveLastReviewComparison(
    entry.headSha,
    ctx.checkpoint,
    prior ? [prior] : [],
    comparisonSpanSet(reviewRow ? [reviewRow] : []),
    ctx.deltaSpans,
    isCurrentHead ? ctx.latestPendingProbe : undefined,
  );
  const comparisons: {
    previousBrief?: PreviousBriefComparisonView;
    lastReview?: LastReviewComparisonView;
  } = {};
  if (previousBrief && "narrativeAvailable" in previousBrief) {
    const row = previousRow;
    if (row) {
      const available =
        row.narrativeBriefId === entry.id && row.narrativeDigest !== null;
      const view = {
        baselineSha: previousBrief.baselineSha,
        baselineIndex: previousBrief.baselineIndex,
        spanSelection: buildSelection(row, "span"),
        selection: buildSelection(row, "narrative"),
        narrativeAvailable: available,
      };
      comparisons.previousBrief =
        available && row.narrativeUnchanged
          ? { ...view, unchanged: true }
          : view;
    }
  } else if (previousBrief) {
    comparisons.previousBrief = previousBrief;
  }
  if (lastReview && "deltaAvailable" in lastReview) {
    const row = reviewRow;
    if (row) {
      const view: Mutable<AvailableLastReviewComparisonView> = {
        baselineSha: lastReview.baselineSha,
        spanSelection: buildSelection(row, "span"),
        selection: buildSelection(row, "delta"),
        deltaAvailable:
          row.deltaDigest !== null && !row.deltaSkipped && !row.deltaUnchanged,
      };
      if (prior) {
        view.baselineIndex = prior.headIndex;
      }
      if (row.deltaSkipped) {
        view.deltaSkipped = true;
      }
      if (row.deltaUnchanged) {
        view.deltaUnchanged = true;
      }
      comparisons.lastReview = view;
    }
  } else if (lastReview) {
    comparisons.lastReview = lastReview;
  }
  return {
    headSha: entry.headSha,
    baseSha: entry.baseSha,
    headIndex: entry.headIndex,
    createdAt: entry.createdAt.toISOString(),
    // Missing projection row: the artifact's own write time is the honest
    // late fallback, never earlier than the real generation start, so it
    // can only under-mark.
    generatedAt: (
      ctx.generatedAtByHead.get(entry.headSha) ?? entry.createdAt
    ).toISOString(),
    comparisons,
  };
}
