import { DiffSides } from "types";
import { DIFF_FILE_HEADER_LEAD } from "../../diff/chunk-layout/consts";
import type { DiffHeaderPaths } from "../../diff/chunk-layout/types";
import { formatDisplayPath } from "../../hidden-chars";
import { hasValidHunks } from "./hunks";

const MOVE_HEADER_LINES = 4;
const FILE_HEADER_LINES = 2;
const INDEX_AND_PATH_LINES = 3;
const INDEX = /^index ([0-9a-f]{4,40})\.\.([0-9a-f]{4,40})( 100(?:644|755))?$/;
const NEW_FILE = /^new file mode 100(?:644|755)$/;
const DELETED_FILE = /^deleted file mode 100(?:644|755)$/;
const SIMILARITY = /^similarity index (?:[1-9]?\d|100)%$/;

function isSafePath(path: string): boolean {
  const unsafe = path
    .split("/")
    .some(
      (part) =>
        !part || part === "." || part === ".." || part.toLowerCase() === ".git",
    );
  const plain = !/["\\]/.test(path) && formatDisplayPath(path) === path;
  const safe = plain && !unsafe;
  return safe;
}

function hasMove(
  lines: readonly string[],
  { pre, post }: DiffHeaderPaths,
): boolean {
  const rename =
    lines[2] === `rename from ${pre}` && lines[3] === `rename to ${post}`;
  const copy =
    lines[2] === `copy from ${pre}` && lines[3] === `copy to ${post}`;
  const matches = SIMILARITY.test(lines[1] ?? "") && (rename || copy);
  return matches;
}

function hasIndex(line: string, added: boolean, deleted: boolean): boolean {
  const index = INDEX.exec(line);
  if (!index) {
    return false;
  }
  const [, oldId = "", newId = "", mode] = index;
  const matches =
    /^0+$/.test(oldId) === added && /^0+$/.test(newId) === deleted;
  const unchangedMode = !added && !deleted;
  const valid = oldId !== newId && matches && Boolean(mode) === unchangedMode;
  return valid;
}

function formatPath(path: string): string {
  return path.includes(" ") ? `${path}\t` : path;
}

export function isWholeFile(
  lines: readonly string[],
  paths: DiffHeaderPaths,
): boolean {
  const { pre, post } = paths;
  const header = `${DIFF_FILE_HEADER_LEAD}a/${pre} b/${post}`;
  const valid = lines[0] === header && isSafePath(pre) && isSafePath(post);
  if (!valid) {
    return false;
  }

  const added = NEW_FILE.test(lines[1] ?? "");
  const deleted = DELETED_FILE.test(lines[1] ?? "");
  const moved = pre !== post;
  const invalidMove = moved && !hasMove(lines, paths);
  if (invalidMove) {
    return false;
  }
  if (lines[1] === "similarity index 100%") {
    const exactMove = moved && lines.length === MOVE_HEADER_LINES;
    return exactMove;
  }
  const ordinaryIndex = added || deleted ? FILE_HEADER_LINES : 1;
  const index = moved ? MOVE_HEADER_LINES : ordinaryIndex;
  if (!hasIndex(lines[index] ?? "", added, deleted)) {
    return false;
  }

  const oldPath = added ? "/dev/null" : formatPath(`a/${pre}`);
  const newPath = deleted ? "/dev/null" : formatPath(`b/${post}`);
  const matches =
    lines[index + 1] === `--- ${oldPath}` &&
    lines[index + 2] === `+++ ${newPath}`;
  if (!matches) {
    return false;
  }
  const first = index + INDEX_AND_PATH_LINES;
  if (added || deleted) {
    const absent = added ? DiffSides.OLD : DiffSides.NEW;
    return hasValidHunks(lines, first, absent);
  }
  return hasValidHunks(lines, first);
}
