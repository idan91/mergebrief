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
  /** The current head's brief generation is still running. */
  readonly latestBriefPending: boolean;
  readonly latestPendingProbe: (baselineSha: string) => Promise<boolean>;
}

export function buildRevisionViews(
  ctx: RevisionViewContext,
): Promise<RevisionView[]> {
  const priorByHead = new Map<string, BriefSpanRow>();
  let latest: BriefSpanRow | undefined;
  let previous: BriefSpanRow | undefined;
  const views = ctx.briefs.map((entry) => {
    if (entry.headSha !== latest?.headSha) {
      previous = latest;
    }
    const checkpoint =
      ctx.checkpoint && priorByHead.get(ctx.checkpoint.lastSubmittedSha);
    const candidates = ctx.certificates.get(entry.headSha) ?? [];
    const rows = candidates.filter((row) =>
      matchesRevision(row, entry, priorByHead.get(row.baselineSha)),
    );
    latest = entry;
    priorByHead.set(entry.headSha, entry);
    return buildRevisionView(entry, ctx, rows, previous, checkpoint);
  });
  return Promise.all(views);
}

async function buildRevisionView(
  entry: BriefSpanRow,
  ctx: RevisionViewContext,
  rows: ComparisonCertificate[],
  previous: BriefSpanRow | undefined,
  prior: BriefSpanRow | undefined,
): Promise<RevisionView> {
  const isCurrentHead = entry.headSha === ctx.currentHeadSha;
  const marks = comparisonSpanSet(rows);
  const previousBrief = derivePreviousBriefComparison(
    entry,
    previous ? [previous] : [],
    marks,
    ctx.narrativeSpans,
    isCurrentHead && ctx.latestBriefPending,
  );
  const lastReview = await deriveLastReviewComparison(
    entry.headSha,
    ctx.checkpoint,
    prior ? [prior] : [],
    marks,
    ctx.deltaSpans,
    isCurrentHead ? ctx.latestPendingProbe : undefined,
  );
  const comparisons: {
    previousBrief?: PreviousBriefComparisonView;
    lastReview?: LastReviewComparisonView;
  } = {};
  if (previousBrief && "narrativeAvailable" in previousBrief) {
    const row = rows.find(
      (item) => item.baselineSha === previousBrief.baselineSha,
    );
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
    const row = rows.find(
      (item) => item.baselineSha === lastReview.baselineSha,
    );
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
