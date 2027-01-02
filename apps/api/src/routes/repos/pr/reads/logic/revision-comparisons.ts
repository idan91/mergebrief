import {
  LastReviewUnavailableReasons,
  type LastReviewUnavailableReason,
} from "contract";
import type { ComparisonSpanRow, GenerationRow } from "persistence";
import { GenerationStatuses, type GenerationStatus } from "types/generations";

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

/**
 * A span GitHub refused keeps its skip record and never gets marks. Marks land
 * before the head's run succeeds, so any other unmarked span is still landing
 * or lost.
 */
export function resolveUnmarkedSpanReason(
  skipped: boolean,
  targetPending: boolean,
): LastReviewUnavailableReason {
  if (skipped) {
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
