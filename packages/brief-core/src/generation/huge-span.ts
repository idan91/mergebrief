import { countHunks, estimateTokens } from "./size";
import {
  BYTES_PER_TOKEN,
  SINGLE_CALL_MAX_HUNKS,
  SINGLE_CALL_MAX_DIFF_TOKENS,
} from "./size/consts";

/** One ratio gates both the delta and the revision-narrative fallback. */
export const DEFAULT_HUGE_SPAN_RATIO = 0.65;

/** Incremental changed lines over whole-PR changed lines, at or above the
 * ratio, is too big to summarize incrementally. */
export function isHugeSpan(
  incrementalChangedLines: number,
  wholePrChangedLines: number,
  ratio: number = DEFAULT_HUGE_SPAN_RATIO,
): boolean {
  if (wholePrChangedLines <= 0) {
    return false;
  }
  return incrementalChangedLines / wholePrChangedLines >= ratio;
}

function exceedsInputLimit(text: string): boolean {
  const tokens = estimateTokens(text, BYTES_PER_TOKEN.DIFF);
  return tokens > SINGLE_CALL_MAX_DIFF_TOKENS;
}

/**
 * A span whose one call would exceed the single-call hunk or input limit. The
 * whole request reads at the diff rate; the span diff is checked alone first
 * so an oversized span is never rendered into a prompt.
 */
export function exceedsCallLimits(
  spanDiff: string,
  renderRequest: () => string,
): boolean {
  return readCallLimit(spanDiff, renderRequest) !== undefined;
}

export type ComparisonLimit = "hunks" | "diff" | "request";

export function readCallLimit(
  spanDiff: string,
  renderRequest: () => string,
): ComparisonLimit | undefined {
  if (countHunks(spanDiff) > SINGLE_CALL_MAX_HUNKS) {
    return "hunks";
  }
  if (exceedsInputLimit(spanDiff)) {
    return "diff";
  }

  return exceedsInputLimit(renderRequest()) ? "request" : undefined;
}

const PROBE_LINES = 20;
const PROBE_HUNKS = 2;

/** Only for a ratio refusal. Production skips before loading ticket context. */
export function readRatioProbe(
  diff: string,
  lines: number,
  defaultPolicy: boolean | undefined,
  fitsRequest: boolean | undefined | (() => boolean | undefined),
): "input-fits" | "excluded" | "unknown" {
  const excluded =
    defaultPolicy === false ||
    fitsRequest === false ||
    lines > PROBE_LINES ||
    countHunks(diff) > PROBE_HUNKS ||
    exceedsInputLimit(diff);
  if (excluded) {
    return "excluded";
  }
  if (!defaultPolicy) {
    return "unknown";
  }
  try {
    const fits =
      typeof fitsRequest === "function" ? fitsRequest() : fitsRequest;
    if (fits === undefined) {
      return "unknown";
    }
    return fits ? "input-fits" : "excluded";
  } catch {
    return "unknown";
  }
}
