import { stripKnownFences } from "../../generation/fences";
import { redactDiffSecrets } from "../../generation/redaction";
import { escapeHiddenCharacters, REMOVED_TEXT_MARK } from "../../hidden-chars";
import type { ExplanationPacketInput } from "./types";

/** Every control character but a tab or a line end, with the terminal colour code it opens. */
const UNREADABLE_TEXT =
  /(?![\n\t])[\p{Cc}\p{Zl}\p{Zp}](?:\[[0-?]*[ -/]*[@-~])?/gu;

/** Leaves an invisible mark where an unreadable character was. */
export function markUnreadableText(text: string): string {
  return text.toWellFormed().replace(UNREADABLE_TEXT, REMOVED_TEXT_MARK);
}

function renderDiffText(text: string): string {
  return escapeHiddenCharacters(text.replaceAll(REMOVED_TEXT_MARK, ""));
}

/**
 * Leaves a diff a reader can see, with its secrets hidden. Every row keeps its
 * number. A changed row no longer matches its file, so it is never quoted.
 */
export function hideUnsafeText(diff: string): string {
  const marked = markUnreadableText(diff);
  return stripKnownFences(redactDiffSecrets(marked, renderDiffText).text);
}

// Bound work before splitting, scanning for secrets or allocating per-row entries.
const MAX_PROMPT_CHARS = 12_288;
const MAX_PATCH_CHARS = 4_000_000;
const MAX_LINE_CHARS = 65_536;
export const MAX_PATCH_ROWS = 100_000;

export function fitsRowLimits(
  diff: string,
  maxRows: number,
  maxLineChars = Number.POSITIVE_INFINITY,
): boolean {
  let rows = 0;
  let start = 0;
  while (start < diff.length) {
    const newline = diff.indexOf("\n", start);
    const length = (newline === -1 ? diff.length : newline) - start;
    rows += 1;
    const isOverLimit = length > maxLineChars || rows > maxRows;
    if (isOverLimit) {
      return false;
    }
    if (newline === -1) {
      break;
    }
    start = newline + 1;
  }
  return true;
}

/** Whether a diff is small enough to scan for secrets in one go. */
export function fitsPatchLimits(diff: string): boolean {
  const fits =
    diff.length <= MAX_PATCH_CHARS &&
    fitsRowLimits(diff, MAX_PATCH_ROWS, MAX_LINE_CHARS);
  return fits;
}

export function fitsPacketLimits(input: ExplanationPacketInput): boolean {
  const fits =
    input.prompt.length <= MAX_PROMPT_CHARS && fitsPatchLimits(input.diff);
  return fits;
}
