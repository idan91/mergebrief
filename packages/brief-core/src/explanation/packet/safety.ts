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
export const MAX_LINE_CHARS = 65_536;
const MAX_PATCH_ROWS = 100_000;

export function fitsPacketLimits(input: ExplanationPacketInput): boolean {
  const { diff, prompt } = input;
  const fitsText =
    prompt.length <= MAX_PROMPT_CHARS && diff.length <= MAX_PATCH_CHARS;
  if (!fitsText) {
    return false;
  }

  let rows = 0;
  let start = 0;
  while (start < diff.length) {
    const newline = diff.indexOf("\n", start);
    const length = (newline === -1 ? diff.length : newline) - start;
    rows += 1;
    if (length > MAX_LINE_CHARS || rows > MAX_PATCH_ROWS) {
      return false;
    }
    if (newline === -1) {
      break;
    }
    start = newline + 1;
  }
  return true;
}
