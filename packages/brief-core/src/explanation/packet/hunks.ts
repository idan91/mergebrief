import { DiffSides, type DiffSide } from "types";
import { HUNK_HEADER, HUNK_LEAD } from "../../diff/chunk-layout/consts";

const NO_NEWLINE = "\\ No newline at end of file";
const DECIMAL = /^(?:0|[1-9]\d*)$/;

interface Range {
  offset: number;
  end: number;
}

function readRange(start?: string, count = "1"): Range | undefined {
  if (!start) {
    return undefined;
  }
  const canonical = DECIMAL.test(start) && DECIMAL.test(count);
  const offset = Number(start) - (count === "0" ? 0 : 1);
  const end = offset + Number(count);
  const valid = canonical && offset >= 0 && Number.isSafeInteger(end);
  return valid ? { offset, end } : undefined;
}

function readHunk(line: string) {
  const header = HUNK_HEADER.exec(line);
  if (!header?.groups) {
    return undefined;
  }
  const trailing = line[header[0].length];
  if (trailing !== undefined && trailing !== " ") {
    return undefined;
  }

  const { oldStart, newStart, oldCount, newCount } = header.groups;
  const pre = readRange(oldStart, oldCount);
  const post = readRange(newStart, newCount);
  if (!pre || !post) {
    return undefined;
  }
  return { pre, post };
}

function readBody(
  lines: readonly string[],
  start: number,
  pre: Range,
  post: Range,
) {
  let oldLine = pre.offset;
  let newLine = post.offset;
  let changed = false;
  let adding = false;
  let index = start;
  let terminal = false;
  while (index < lines.length) {
    const line = lines[index];
    const bodyEnd = line === undefined || line.startsWith(HUNK_LEAD);
    if (bodyEnd) {
      break;
    }
    const marker = line[0];
    const source = marker === "+" || marker === "-" || marker === " ";
    const reversed = adding && marker === "-";
    if (!source || reversed) {
      return undefined;
    }
    adding = marker === "+";
    changed ||= marker !== " ";
    if (marker !== "+") {
      oldLine += 1;
    }
    if (marker !== "-") {
      newLine += 1;
    }
    index += 1;

    if (lines[index] === NO_NEWLINE) {
      const missingOld = marker !== "+" && oldLine !== pre.end;
      const missingNew = marker !== "-" && newLine !== post.end;
      if (missingOld || missingNew) {
        return undefined;
      }
      terminal = true;
      index += 1;
    }
  }
  const complete = changed && oldLine === pre.end && newLine === post.end;
  const truncated = terminal && index !== lines.length;
  const valid = complete && !truncated;
  return valid ? index : undefined;
}

export function hasValidHunks(
  lines: readonly string[],
  first: number,
  absent?: DiffSide,
): boolean {
  let oldEnd = 0;
  let newEnd = 0;
  let index = first;
  while (index < lines.length) {
    const hunk = readHunk(lines[index] ?? "");
    if (!hunk) {
      return false;
    }
    const { pre, post } = hunk;
    const invalidOld = absent === DiffSides.OLD && pre.end !== 0;
    const invalidNew = absent === DiffSides.NEW && post.end !== 0;
    if (invalidOld || invalidNew) {
      return false;
    }
    const gap = pre.offset - oldEnd;
    const aligned = gap >= 0 && gap === post.offset - newEnd;
    if (!aligned) {
      return false;
    }

    const next = readBody(lines, index + 1, pre, post);
    if (next === undefined) {
      return false;
    }
    oldEnd = pre.end;
    newEnd = post.end;
    index = next;
  }
  return first < lines.length;
}
