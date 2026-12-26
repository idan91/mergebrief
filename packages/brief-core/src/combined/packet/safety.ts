import {
  sanitizeUntrustedDiff,
  sanitizeUntrustedLine,
} from "../../generation/untrusted-text";
import { formatDisplayPath } from "../../hidden-chars";
import type { CombinedPacketInput } from "./types";

const BAD_DIFF_CHARACTER = /(?![\n\t])[\p{Cc}\p{Zl}\p{Zp}\uFFFD]/u;

function isMetadataLine(text: string): boolean {
  const readable =
    text.isWellFormed() && !text.includes("\uFFFD") && text.trim() !== "";
  const unchanged =
    readable &&
    formatDisplayPath(text) === text &&
    sanitizeUntrustedLine(text) === text;
  return unchanged;
}

export function isSafeInput({
  diff,
  title,
  description,
}: CombinedPacketInput): boolean {
  const metadata = isMetadataLine(title) && isMetadataLine(description);
  if (!metadata) {
    return false;
  }

  const readable = diff.isWellFormed() && !BAD_DIFF_CHARACTER.test(diff);
  const unchanged = readable && sanitizeUntrustedDiff(diff) === diff;
  return unchanged;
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
