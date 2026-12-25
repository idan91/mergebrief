import { DiffSides } from "types";
import {
  DIFF_FILE_HEADER_LEAD,
  GIT_QUOTE,
  HUNK_LEAD,
  POST_PATH_LINES,
  POST_SIDE_PREFIX,
  PRE_PATH_LINES,
  PRE_SIDE_PREFIX,
} from "../../diff/chunk-layout/consts";
import { readPathLine } from "../../diff/chunk-layout/logic/header-paths";
import type { DiffHeaderPaths } from "../../diff/chunk-layout/types";
import { formatDisplayPath } from "../../hidden-chars";
import { hasValidHunks } from "./hunks";

const MODE_CHANGE_LINES = 2;
const MOVE_LINES = 3;
const PATH_LINES = 2;
const INDEX =
  /^index ([0-9a-f]{4,40})\.\.([0-9a-f]{4,40})( (?:100644|100755|120000|160000))?$/;
const NEW_FILE = /^new file mode (?:100644|100755|120000|160000)$/;
const DELETED_FILE = /^deleted file mode (?:100644|100755|120000|160000)$/;
/** A mode's first half says file, link or submodule; the rest is permissions. */
const FILE_KIND = / mode (\d{3})\d{3}$/;
const OLD_MODE = /^old mode (?:100644|100755)$/;
const NEW_MODE = /^new mode (?:100644|100755)$/;
/** A symbolic link's or a submodule's mode, wherever git writes one. */
const LINK_MODE =
  /^(?:(?:new|deleted) file mode|index [0-9a-f.]+) (?:120000|160000)$/;
const SIMILARITY = /^similarity index (?:[1-9]?\d|100)%$/;
const SAME_CONTENT = "similarity index 100%";
const BINARY = /^Binary files .+ differ$/;
const NO_FILE = "/dev/null";
/** What git only ever writes inside a quoted path. */
const ESCAPED_CHARS = /["\\]/;

/** How the lines above the hunks say the file changed. */
interface FileChange {
  readonly added: boolean;
  readonly deleted: boolean;
  readonly modeChanged: boolean;
}

function isInsideRepo(path: string): boolean {
  const escapes = path
    .split("/")
    .some(
      (part) =>
        !part || part === "." || part === ".." || part.toLowerCase() === ".git",
    );
  return !escapes;
}

function isPlainPath(path: string): boolean {
  return !ESCAPED_CHARS.test(path) && formatDisplayPath(path) === path;
}

/** An unquoted header spells both paths as they are, so it holds nothing git would have quoted. */
function matchesHeader(line: string, { pre, post }: DiffHeaderPaths): boolean {
  if (line.includes(GIT_QUOTE)) {
    return true;
  }
  const header = `${DIFF_FILE_HEADER_LEAD}a/${pre} b/${post}`;
  return line === header && !ESCAPED_CHARS.test(line);
}

/** A name git could not spell in UTF-8 keeps its quotes, and the side prefix inside them. */
function dropQuotedSide(path: string, side: string): string {
  const lead = GIT_QUOTE + side;
  const quoted = path.startsWith(lead) && path.endsWith(GIT_QUOTE);
  return quoted ? GIT_QUOTE + path.slice(lead.length) : path;
}

function isMove({ pre, post }: DiffHeaderPaths): boolean {
  const from = dropQuotedSide(pre, PRE_SIDE_PREFIX);
  const to = dropQuotedSide(post, POST_SIDE_PREFIX);
  return from !== to;
}

function hasMove(
  [similarity = "", from = "", to = ""]: readonly string[],
  { pre, post }: DiffHeaderPaths,
): boolean {
  const kind = from.startsWith("copy ") ? "copy " : "rename ";
  const matches =
    SIMILARITY.test(similarity) &&
    from.startsWith(`${kind}from `) &&
    to.startsWith(`${kind}to `) &&
    readPathLine(from, PRE_PATH_LINES) === pre &&
    readPathLine(to, POST_PATH_LINES) === post;
  return matches;
}

function hasIndex(line: string, change: FileChange): boolean {
  const index = INDEX.exec(line);
  if (!index) {
    return false;
  }
  const { added, deleted, modeChanged } = change;
  const [, oldId = "", newId = "", mode] = index;
  const matches =
    /^0+$/.test(oldId) === added && /^0+$/.test(newId) === deleted;
  const keepsMode = !added && !deleted && !modeChanged;
  const valid = oldId !== newId && matches && Boolean(mode) === keepsMode;
  return valid;
}

function hasPathLines(
  [from = "", to = ""]: readonly string[],
  { pre, post }: DiffHeaderPaths,
  { added, deleted }: FileChange,
): boolean {
  const oldPath = readPathLine(from, PRE_PATH_LINES);
  const newPath = readPathLine(to, POST_PATH_LINES);
  const oldOk = added ? from === `--- ${NO_FILE}` : oldPath === pre;
  const newOk = deleted ? to === `+++ ${NO_FILE}` : newPath === post;
  const valid =
    from.startsWith("--- ") && to.startsWith("+++ ") && oldOk && newOk;
  return valid;
}

function hasWholeHunks(
  lines: readonly string[],
  first: number,
  { added, deleted }: FileChange,
): boolean {
  if (added || deleted) {
    const absent = added ? DiffSides.OLD : DiffSides.NEW;
    return hasValidHunks(lines, first, absent);
  }
  return hasValidHunks(lines, first);
}

/** Whether every line of the patch is accounted for, in each form git writes one. */
export function isWholeFile(
  lines: readonly string[],
  paths: DiffHeaderPaths,
): boolean {
  const { pre, post } = paths;
  const [header = "", first = "", second = ""] = lines;
  const named =
    matchesHeader(header, paths) && isInsideRepo(pre) && isInsideRepo(post);
  if (!named) {
    return false;
  }

  const added = NEW_FILE.test(first);
  const deleted = DELETED_FILE.test(first);
  const modeChanged = OLD_MODE.test(first) && NEW_MODE.test(second);
  const change: FileChange = { added, deleted, modeChanged };
  let next = 1;
  if (added || deleted) {
    next += 1;
  } else if (modeChanged) {
    next += MODE_CHANGE_LINES;
  }

  const moved = isMove(paths);
  if (moved) {
    const move = lines.slice(next, next + MOVE_LINES);
    if (added || deleted || !hasMove(move, paths)) {
      return false;
    }
    next += MOVE_LINES;
  }
  // Similarity ignores the order of lines, so only a move with nothing below it kept its text.
  const sameContent = moved && lines[next - MOVE_LINES] === SAME_CONTENT;
  if (next === lines.length) {
    return sameContent || (modeChanged && !moved);
  }

  if (!hasIndex(lines[next] ?? "", change)) {
    return false;
  }
  next += 1;
  // An empty file has nothing below its index line.
  if (next === lines.length) {
    return added || deleted;
  }
  if (BINARY.test(lines[next] ?? "")) {
    return next + 1 === lines.length;
  }
  const pathLines = lines.slice(next, next + PATH_LINES);
  const complete =
    hasPathLines(pathLines, paths, change) &&
    hasWholeHunks(lines, next + PATH_LINES, change);
  return complete;
}

/**
 * Whether two patches are one file that changed kind, such as a file replaced
 * by a symbolic link: git writes the old one deleted, then the new one added.
 */
export function isKindChange(
  [oldHeader, deleted = ""]: readonly string[],
  [newHeader, added = ""]: readonly string[],
): boolean {
  const oldKind = DELETED_FILE.test(deleted) && FILE_KIND.exec(deleted)?.[1];
  const newKind = NEW_FILE.test(added) && FILE_KIND.exec(added)?.[1];
  const swapped = Boolean(oldKind && newKind) && oldKind !== newKind;
  return swapped && oldHeader === newHeader;
}

/** A link or a submodule has no file text to check a passage against, and a path that needs escapes has no plain name to ask for. */
export function isQuotable(
  lines: readonly string[],
  { pre, post }: DiffHeaderPaths,
): boolean {
  const hunks = lines.findIndex((line) => line.startsWith(HUNK_LEAD));
  const header = lines.slice(0, Math.max(hunks, 0));
  const linked = header.some((line) => LINK_MODE.test(line));
  return !linked && isPlainPath(pre) && isPlainPath(post);
}
