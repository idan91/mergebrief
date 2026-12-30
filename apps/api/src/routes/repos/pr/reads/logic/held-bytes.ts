import type { SizedDiff } from "../types";

const PAST_LATIN1_PATTERN = /[\u{100}-\u{10ffff}]/u;

/** V8 holds a Latin-1-only string at one byte per unit, any other at two. */
export function measureHeldBytes(diff: string): number {
  const bytesPerUnit = PAST_LATIN1_PATTERN.test(diff) ? 2 : 1;
  return diff.length * bytesPerUnit;
}

/** Per split line, beside its characters: an array slot and a sliced string's header. */
const LINE_OVERHEAD_BYTES = 40;
const MAX_BYTES_PER_UNIT = 2;

/** The most V8 holds for a file's split lines. */
export function measureHeldLineBytes(lines: readonly string[]): number {
  let units = 0;
  for (const line of lines) {
    units += line.length;
  }
  return lines.length * LINE_OVERHEAD_BYTES + units * MAX_BYTES_PER_UNIT;
}

export function readSizedBytes(entry: SizedDiff): number {
  return entry.bytes;
}
