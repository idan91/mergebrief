import type { Mutable } from "types/utils";
import { buildSelection, matchesRevision } from "./comparison-selection";
import type { BriefSpanRow, ComparisonCertificate } from "persistence";
import type {
  AvailableLastReviewComparisonView,
  AvailablePreviousBriefComparisonView,
  LastReviewComparisonView,
  PreviousBriefComparisonView,
  RevisionComparisons,
  RevisionView,
} from "contract";
import { resolveUnmarkedSpanReason, spanKey } from "./revision-comparisons";

/** The requesting reviewer's own checkpoint. */
export interface CheckpointBaseline {
  readonly lastSubmittedSha: string;
}

export interface RevisionViewContext {
  readonly briefs: readonly BriefSpanRow[];
  readonly certificates: ReadonlyMap<string, readonly ComparisonCertificate[]>;
  /** Spans without marks whose delta is a skip record. */
  readonly skippedDeltas: ReadonlySet<string>;
  /** Spans without marks whose narrative is a skip record. */
  readonly skippedNarratives: ReadonlySet<string>;
  readonly checkpoint: CheckpointBaseline | undefined;
  /** First-enqueue time per head; fallback is the artifact's own write time. */
  readonly generatedAtByHead: ReadonlyMap<string, Date>;
  readonly currentHeadSha: string;
  readonly currentBaseSha: string | null;
  /** The current head's brief generation is still running. */
  readonly latestBriefPending: boolean;
}

export function buildRevisionViews(ctx: RevisionViewContext): RevisionView[] {
  const checkpointSha = ctx.checkpoint?.lastSubmittedSha;
  const newestCheckpoint = ctx.briefs.findLast(
    (row) => row.headSha === checkpointSha,
  );
  let earlierCheckpoint: BriefSpanRow | undefined;
  let latest: BriefSpanRow | undefined;
  let previous: BriefSpanRow | undefined;
  return ctx.briefs.map((entry) => {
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

/**
 * Against the newest earlier brief on another head. Its marks row decides what
 * is offered: a missing narrative only downgrades `narrativeAvailable`.
 */
function shapePreviousBrief(
  entry: BriefSpanRow,
  previous: BriefSpanRow | undefined,
  row: ComparisonCertificate | undefined,
  ctx: RevisionViewContext,
  targetPending: boolean,
): PreviousBriefComparisonView | undefined {
  if (!previous) {
    return undefined;
  }
  const baseline = {
    baselineSha: previous.headSha,
    baselineIndex: previous.headIndex,
  };
  if (!row) {
    const span = spanKey(previous.headSha, entry.headSha);
    const skipped = ctx.skippedNarratives.has(span);
    const unavailable = resolveUnmarkedSpanReason(skipped, targetPending);
    return { ...baseline, unavailable };
  }

  const narrativeAvailable =
    row.narrativeBriefId === entry.id && row.narrativeDigest !== null;
  const view: Mutable<AvailablePreviousBriefComparisonView> = {
    ...baseline,
    spanSelection: buildSelection(row, "span"),
    selection: buildSelection(row, "narrative"),
    narrativeAvailable,
  };
  if (narrativeAvailable && row.narrativeUnchanged) {
    view.unchanged = true;
  }
  return view;
}

/** Absent when there is nothing to compare: no checkpoint, or it is this head. */
function shapeLastReview(
  entry: BriefSpanRow,
  prior: BriefSpanRow | undefined,
  row: ComparisonCertificate | undefined,
  ctx: RevisionViewContext,
  targetPending: boolean,
): LastReviewComparisonView | undefined {
  const baselineSha = ctx.checkpoint?.lastSubmittedSha;
  if (baselineSha === undefined || baselineSha === entry.headSha) {
    return undefined;
  }
  if (!row) {
    const skipped = ctx.skippedDeltas.has(spanKey(baselineSha, entry.headSha));
    return { unavailable: resolveUnmarkedSpanReason(skipped, targetPending) };
  }

  const view: Mutable<AvailableLastReviewComparisonView> = {
    baselineSha,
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
  return view;
}

function buildRevisionView(
  entry: BriefSpanRow,
  ctx: RevisionViewContext,
  previous: BriefSpanRow | undefined,
  prior: BriefSpanRow | undefined,
  previousRow: ComparisonCertificate | undefined,
  reviewRow: ComparisonCertificate | undefined,
): RevisionView {
  const isCurrentHead = entry.headSha === ctx.currentHeadSha;
  const targetPending = isCurrentHead && ctx.latestBriefPending;

  const previousBrief = shapePreviousBrief(
    entry,
    previous,
    previousRow,
    ctx,
    targetPending,
  );
  const lastReview = shapeLastReview(
    entry,
    prior,
    reviewRow,
    ctx,
    targetPending,
  );
  const comparisons: Mutable<RevisionComparisons> = {};
  if (previousBrief) {
    comparisons.previousBrief = previousBrief;
  }
  if (lastReview) {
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
