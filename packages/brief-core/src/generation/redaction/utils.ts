import type {
  LineFormat,
  LineMatch,
  TokenFormat,
  TokenLineFormat,
  TokenRunPatterns,
} from "./types";

const JWT_SEGMENT_COUNT = 3;

type LineFlags = "" | "i";

interface CompiledFormat<Format extends LineFormat> {
  readonly format: Format;
  readonly required: string;
  readonly pattern: RegExp;
}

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

/** Where no token char precedes the token, or right after an escape. */
function buildTokenStart(tokenChars: string): string {
  return String.raw`(?<=^|[^${tokenChars}]|${ESCAPE_BEFORE_TOKEN})`;
}

export function buildTokenLineFormat(format: TokenFormat): TokenLineFormat {
  const { prefix, tail, tokenChars } = format;
  return {
    ...format,
    lead: buildTokenStart(tokenChars),
    required: prefix,
    rest: `(?:${tail})(?![${tokenChars}])`,
  };
}

export function buildTokenRunPatterns(format: TokenFormat): TokenRunPatterns {
  const { prefix, tail, tokenChars } = format;
  const start = buildTokenStart(tokenChars);
  const body = `(?:${prefix})(?:${tail})`;
  return {
    whole: new RegExp(`${start}${body}(?![${tokenChars}])`, "g"),
    runOn: new RegExp(
      String.raw`${start}(?=(?<run>${body}))\k<run>(?=[${tokenChars}])`,
      "g",
    ),
  };
}

/** Throws on a part that is no whole expression, which could close its group and leave `required` optional. */
function compilePart(part: string, flags: LineFlags): string {
  return new RegExp(part, flags).source;
}

/** `\1` or `\k<name>`, which reads differently alone than inside a pattern. */
const BACK_REFERENCE = /\\[1-9k]/;

function compileFormat<Format extends LineFormat>(
  format: Format,
  flags: LineFlags,
): CompiledFormat<Format> {
  if (BACK_REFERENCE.test(format.required)) {
    throw new Error("What a line format requires cannot refer to a group");
  }
  const lead = compilePart(format.lead, flags);
  const required = compilePart(format.required, flags);
  const rest = compilePart(format.rest, flags);
  const pattern = new RegExp(
    `(?<lead>${lead})(?<required>${required})(?:${rest})`,
    `g${flags}`,
  );
  return { format, required, pattern };
}

/**
 * The scan of one line for `formats`, a format at a time. It first looks for
 * what any of them requires, read from the same entries under the same flags,
 * so a skipped line can hold no match.
 */
export function createLineScan<Format extends LineFormat>(
  formats: readonly Format[],
  flags: LineFlags = "",
): (text: string) => LineMatch<Format>[] {
  const compiled = formats.map((format) => compileFormat(format, flags));
  const anyRequired = compiled.map(({ required }) => `(?:${required})`);
  const check = new RegExp(anyRequired.join("|"), flags);

  return (text) => {
    if (!check.test(text)) {
      return [];
    }
    return compiled.flatMap(({ format, pattern }) => {
      const matches = [...text.matchAll(pattern)];
      return matches.map((match) => ({ format, match }));
    });
  };
}
