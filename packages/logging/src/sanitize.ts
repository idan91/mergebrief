import { scrubSecrets, URL_SHAPED_DETAIL } from "./scrub";

const ERROR_DETAIL_MAX = 300;

/**
 * First line only, URL- and credential-shaped substrings redacted, capped at
 * 300 chars.
 * An empty result stays empty (empty input, or a leading newline): fallback
 * copy is the caller's decision, so gate on the return value, not the input.
 */
export function sanitizeErrorDetail(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  return scrubSecrets(firstLine, URL_SHAPED_DETAIL).slice(0, ERROR_DETAIL_MAX);
}
