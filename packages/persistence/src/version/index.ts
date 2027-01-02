import { DEV_VERSION } from "brief-core/semver";
import type { ServerVersionResult } from "./types";

/** `SERVER_VERSION` rides the `MergeBrief-Version` response header, which
 * refuses whitespace and non-ASCII. */
const HEADER_TOKEN_PATTERN = /^[\x21-\x7E]+$/;
const NOT_HEADER_TOKEN = "must be printable ASCII without spaces";

/** Unset and empty both mean a dev build: compose passes an unset variable
 * through as an empty string. */
export function parseServerVersion(
  raw: string | undefined,
): ServerVersionResult {
  if (raw === undefined || raw === "") {
    return { ok: true, value: DEV_VERSION };
  }
  const isHeaderToken = HEADER_TOKEN_PATTERN.test(raw);
  if (!isHeaderToken) {
    return { ok: false, error: NOT_HEADER_TOKEN };
  }
  return { ok: true, value: raw };
}
