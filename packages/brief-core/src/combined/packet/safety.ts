import { sanitizeUntrustedDiff } from "../../generation/untrusted-text";
import type { CombinedPacketInput } from "./types";

/** Every control character but a tab or a line end, with the terminal colour code it opens. */
const UNREADABLE_TEXT =
  /(?![\n\t])[\p{Cc}\p{Zl}\p{Zp}](?:\[[0-?]*[ -/]*[@-~])?/gu;

export function removeUnreadableText(text: string): string {
  return text.replace(UNREADABLE_TEXT, "");
}

/**
 * Removes unreadable characters, then hides secrets, in that order: one inside
 * a token would otherwise keep the token from being recognised. Every row keeps
 * its number. A changed row no longer matches its file, so it is never quoted.
 */
export function hideUnsafeText(diff: string): string {
  const readable = removeUnreadableText(diff.toWellFormed());
  return sanitizeUntrustedDiff(readable);
}

// Bound work before splitting, scanning for secrets or allocating per-row entries.
const MAX_PROMPT_CHARS = 8_192;
const MAX_PATCH_CHARS = 4_000_000;
const MAX_LINE_CHARS = 65_536;
const MAX_PATCH_ROWS = 100_000;

export function fitsPacketLimits(input: CombinedPacketInput): boolean {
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
