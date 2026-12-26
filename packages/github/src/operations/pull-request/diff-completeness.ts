import type { ResponseHeaders } from "@octokit/types";

/** A patch's first line and, for an added or deleted file, what kind of file it was. */
const FILE_HEADER_PATTERN =
  /^diff --git (?<name>.*)(?:\n(?<change>new|deleted) file mode (?<kind>\d{3})\d{3}$)?/gm;

const IDENTITY_ENCODING = "identity";

type FileHeader = Partial<Record<string, string>>;

/** Git writes a file that changed kind, such as one replaced by a symbolic link, as the old one deleted and the new one added. */
function isKindChange(before: FileHeader, after: FileHeader): boolean {
  const replaced =
    before["change"] === "deleted" &&
    after["change"] === "new" &&
    before["name"] === after["name"];
  return replaced && before["kind"] !== after["kind"];
}

/** The files a diff holds, counted as GitHub counts a pull request's: a file that changed kind is one. */
export function countDiffFiles(diff: string): number {
  let count = 0;
  let previous: FileHeader = {};
  for (const { groups = {} } of diff.matchAll(FILE_HEADER_PATTERN)) {
    if (!isKindChange(previous, groups)) {
      count += 1;
    }
    previous = groups;
  }
  return count;
}

/**
 * undici decodes gzip but keeps the compressed `content-length`, so only an
 * identity reply's length is comparable. A non-UTF-8 byte re-encodes longer,
 * never shorter, so a short count is truncation.
 */
export function isShortOfDeclaredLength(
  diff: string,
  headers: ResponseHeaders,
): boolean {
  const encoding = headers["content-encoding"];
  const declared = Number(headers["content-length"]);
  const isComparable =
    (encoding === undefined || encoding === IDENTITY_ENCODING) &&
    Number.isSafeInteger(declared);
  if (!isComparable) {
    return false;
  }
  return Buffer.byteLength(diff, "utf8") < declared;
}
