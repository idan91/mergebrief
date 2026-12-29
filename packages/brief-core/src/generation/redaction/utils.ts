import type { TokenPattern } from "./types";

const JWT_SEGMENT_COUNT = 3;

function isJsonObjectSegment(segment: string): boolean {
  try {
    const decoded = Buffer.from(segment, "base64url").toString("utf8");
    const parsed: unknown = JSON.parse(decoded);
    const isObject = typeof parsed === "object" && parsed !== null;
    return isObject;
  } catch {
    return false;
  }
}

export function isJwt(match: string): boolean {
  const segments = match.split(".");
  const [header = "", payload = ""] = segments;
  const isThreeSegments = segments.length === JWT_SEGMENT_COUNT;
  const isJwtShape =
    isThreeSegments &&
    isJsonObjectSegment(header) &&
    isJsonObjectSegment(payload);
  return isJwtShape;
}

/** Escapes whose last char is a token char: `\n`, `%22`, `\u0022`, `\x22`. */
export const ESCAPE_BEFORE_TOKEN = String.raw`\\[nrt]|%[0-9A-Fa-f]{2}|\\u[0-9A-Fa-f]{4}|\\x[0-9A-Fa-f]{2}`;

/** Both patterns start where no token char precedes the token, or right after an escape. */
export function buildTokenPatterns(
  body: string,
  tokenChars: string,
): Pick<TokenPattern, "pattern" | "runOnPattern"> {
  const start = String.raw`(?<=^|[^${tokenChars}]|${ESCAPE_BEFORE_TOKEN})`;
  return {
    pattern: new RegExp(`${start}(?:${body})(?![${tokenChars}])`, "g"),
    runOnPattern: new RegExp(
      String.raw`${start}(?=(?<run>${body}))\k<run>(?=[${tokenChars}])`,
      "g",
    ),
  };
}
