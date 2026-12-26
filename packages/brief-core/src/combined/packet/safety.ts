import {
  sanitizeUntrustedDiff,
  sanitizeUntrustedLine,
} from "../../generation/untrusted-text";
import { formatDisplayPath } from "../../hidden-chars";
import type { CombinedPacketInput } from "./types";

/** Every control character but a tab or a line end, with the terminal colour code it opens. */
const UNREADABLE_TEXT =
  /(?![\n\t])[\p{Cc}\p{Zl}\p{Zp}](?:\[[0-?]*[ -/]*[@-~])?/gu;

function isMetadataLine(text: string): boolean {
  const readable =
    text.isWellFormed() && !text.includes("\uFFFD") && text.trim() !== "";
  const unchanged =
    readable &&
    formatDisplayPath(text) === text &&
    sanitizeUntrustedLine(text) === text;
  return unchanged;
}

export function isSafeMetadata({
  title,
  description,
}: CombinedPacketInput): boolean {
  return isMetadataLine(title) && isMetadataLine(description);
}

/**
 * Removes unreadable characters, then hides secrets, in that order: one inside
 * a token would otherwise keep the token from being recognised. Every row keeps
 * its number. A changed row no longer matches its file, so it is never quoted.
 */
export function hideUnsafeText(diff: string): string {
  const readable = diff.toWellFormed().replace(UNREADABLE_TEXT, "");
  return sanitizeUntrustedDiff(readable);
}

// Bound work before splitting, scanning for secrets or allocating per-row entries.
const MAX_METADATA_CHARS = 4_096;
const MAX_PROMPT_CHARS = 8_192;
const MAX_PATCH_CHARS = 4_000_000;
const MAX_LINE_CHARS = 65_536;
const MAX_PATCH_ROWS = 100_000;

export function fitsPacketLimits(input: CombinedPacketInput): boolean {
  const { title, description, diff, prompt } = input;
  const fitsMetadata =
    title.length <= MAX_METADATA_CHARS &&
    description.length <= MAX_METADATA_CHARS;
  const fitsText =
    prompt.length <= MAX_PROMPT_CHARS && diff.length <= MAX_PATCH_CHARS;
  if (!fitsMetadata || !fitsText) {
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
