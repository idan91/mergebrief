// The PR-meta comparison machinery: span-existence joins and the
// previous-brief / last-review derivations. Pure over lean listing rows.
import {
  LastReviewUnavailableReasons,
  type AvailableLastReviewComparisonView,
  type AvailablePreviousBriefComparisonView,
  type LastReviewComparisonView,
  type LastReviewUnavailableReason,
  type PreviousBriefComparisonView,
} from "contract";
import {
  type BriefSpanRow,
  type ComparisonSpanRow,
  type DeltaSpanRow,
  type GenerationRow,
  type NarrativeSpanRow,
} from "persistence";
import { GenerationStatuses, type GenerationStatus } from "types/generations";
import type { Mutable } from "types/utils";

// Span-existence joins: a `Set` of packed keys turns per-revision availability
// into an in-memory lookup (space separator. SHAs are hex, never contain it).
const SPAN_KEY_SEP = " ";
export function spanKey(baseline: string, head: string): string {
  return `${baseline}${SPAN_KEY_SEP}${head}`;
}
export function comparisonSpanSet(
  rows: readonly ComparisonSpanRow[],
): ReadonlySet<string> {
  return new Set(rows.map((row) => spanKey(row.baselineSha, row.headSha)));
}
/** A span's delta row is a Delta Brief to offer, or the skip or no-change record standing in for one. */
export interface DeltaSpanSets {
  readonly available: ReadonlySet<string>;
  readonly skipped: ReadonlySet<string>;
  readonly unchanged: ReadonlySet<string>;
}

export function buildDeltaSpanSets(
  rows: readonly DeltaSpanRow[],
): DeltaSpanSets {
  const available = new Set<string>();
  const skipped = new Set<string>();
  const unchanged = new Set<string>();
  for (const row of rows) {
    const key = spanKey(row.baselineSha, row.headSha);
    if (row.skipped) {
      skipped.add(key);
    } else if (row.unchanged) {
      unchanged.add(key);
    } else {
      available.add(key);
    }
  }
  return { available, skipped, unchanged };
}

/** Every span with a narrative row, and those whose row is the no-change or the skip record. */
export interface NarrativeSpanSets {
  readonly written: ReadonlySet<string>;
  readonly unchanged: ReadonlySet<string>;
  readonly skipped: ReadonlySet<string>;
}

export function buildNarrativeSpanSets(
  rows: readonly NarrativeSpanRow[],
): NarrativeSpanSets {
  const written = new Set<string>();
  const unchanged = new Set<string>();
  const skipped = new Set<string>();
  for (const row of rows) {
    const key = spanKey(row.prevHeadSha, row.headSha);
    written.add(key);
    if (row.unchanged) {
      unchanged.add(key);
    }
    if (row.skipped) {
      skipped.add(key);
    }
  }
  return { written, unchanged, skipped };
}

/**
 * Previous-brief comparison availability for a GIVEN briefed head: the
 * highest-index brief BELOW this one whose head differs (the worker's own
 * baseline rule), restricting to a lower index is what makes this correct for
 * a HISTORICAL head, not only the latest. Offered only when the mechanical
 * marks row exists (marks are the sole highlight truth); a missing narrative
 * only downgrades `narrativeAvailable`. Without marks the view says why, and
 * `targetPending` is true only while the target head's brief still generates.
 */
export function derivePreviousBriefComparison(
  target: BriefSpanRow,
  briefs: readonly BriefSpanRow[],
  markSpans: ReadonlySet<string>,
  narrativeSpans: NarrativeSpanSets,
  targetPending: boolean,
): PreviousBriefComparisonView | undefined {
  // `briefs` is ordered by headIndex ascending → the last lower-index match is
  // the highest-index previous briefed head.
  let previous: BriefSpanRow | undefined;
  for (const row of briefs) {
    if (row.headIndex < target.headIndex && row.headSha !== target.headSha) {
      previous = row;
    }
  }
  if (previous === undefined) {
    return undefined;
  }
  const span = spanKey(previous.headSha, target.headSha);
  if (!markSpans.has(span)) {
    return {
      baselineSha: previous.headSha,
      baselineIndex: previous.headIndex,
      unavailable: resolveUnmarkedSpanReason(
        narrativeSpans.skipped.has(span),
        targetPending,
      ),
    };
  }
  const view: Mutable<AvailablePreviousBriefComparisonView> = {
    baselineSha: previous.headSha,
    baselineIndex: previous.headIndex,
    narrativeAvailable: narrativeSpans.written.has(span),
  };
  if (narrativeSpans.unchanged.has(span)) {
    view.unchanged = true;
  }
  return view;
}

/** A span GitHub refused keeps the narrative's skip record and never gets marks; any other unmarked span is still landing or lost. */
function resolveUnmarkedSpanReason(
  narrativeSkipped: boolean,
  targetPending: boolean,
): LastReviewUnavailableReason {
  if (narrativeSkipped) {
    return LastReviewUnavailableReasons.SPAN_TOO_LARGE;
  }
  if (targetPending) {
    return LastReviewUnavailableReasons.PENDING;
  }
  return LastReviewUnavailableReasons.BASELINE_UNAVAILABLE;
}

function isNonTerminal(status: GenerationStatus): boolean {
  return (
    status === GenerationStatuses.PENDING ||
    status === GenerationStatuses.RUNNING
  );
}

/** The head's brief generation is still running, so its spans may still land. */
export function isBriefGenerationPending(
  latestBriefGeneration: GenerationRow | undefined,
  headSha: string,
): boolean {
  return (
    latestBriefGeneration !== undefined &&
    latestBriefGeneration.headSha === headSha &&
    isNonTerminal(latestBriefGeneration.status)
  );
}

/** The requesting reviewer's checkpoint slice `deriveLastReviewComparison` needs. */
export interface CheckpointBaseline {
  readonly lastSubmittedSha: string;
}

/**
 * Derive `lastReview` at a GIVEN head from the REQUESTING reviewer's checkpoint.
 * Absent when there is nothing to explain: no checkpoint, or the checkpoint IS
 * this head (empty span). A returning live head may have an older Brief index
 * than its Checkpoint. Certified marks determine the direction.
 *
 * `targetPending` is true only while the current head's brief still generates:
 * marks land before that run succeeds, so a span without them may still get them.
 */
export function deriveLastReviewComparison(
  headSha: string,
  checkpoint: CheckpointBaseline | undefined,
  briefs: readonly BriefSpanRow[],
  markSpans: ReadonlySet<string>,
  deltaSpans: DeltaSpanSets,
  targetPending: boolean,
): LastReviewComparisonView | undefined {
  if (checkpoint === undefined || checkpoint.lastSubmittedSha === headSha) {
    return undefined;
  }
  const baselineSha = checkpoint.lastSubmittedSha;
  const span = spanKey(baselineSha, headSha);
  if (markSpans.has(span)) {
    const baselineIndex = briefs.findLast(
      (row) => row.headSha === baselineSha,
    )?.headIndex;
    const view: Mutable<AvailableLastReviewComparisonView> = {
      deltaAvailable: deltaSpans.available.has(span),
      baselineSha,
    };
    if (deltaSpans.skipped.has(span)) {
      view.deltaSkipped = true;
    }
    if (deltaSpans.unchanged.has(span)) {
      view.deltaUnchanged = true;
    }
    if (baselineIndex !== undefined) {
      view.baselineIndex = baselineIndex;
    }
    return view;
  }
  // A span GitHub refused has no marks; its skip record says why.
  if (deltaSpans.skipped.has(span)) {
    return { unavailable: LastReviewUnavailableReasons.SPAN_TOO_LARGE };
  }
  return {
    unavailable: targetPending
      ? LastReviewUnavailableReasons.PENDING
      : LastReviewUnavailableReasons.BASELINE_UNAVAILABLE,
  };
}
