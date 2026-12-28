import { describeGroups, describeShortened, REQUEST_LISTS } from "./request";
import type { RequestGroup, ShortenedPatch } from "./types";

const DECIMAL_BASE = 10;

export interface PacketListSizes {
  readonly groups: readonly number[];
  readonly groupLabel: number;
  readonly fileLabel: number;
  readonly measureFiles: (
    files: readonly ShortenedPatch[],
  ) => readonly number[];
}

/** The bytes of each list entry, including a comma. Each label allows for the missing first comma. */
export function measureLists(
  groups: readonly RequestGroup[],
  measure: (text: string) => number,
): PacketListSizes {
  const measureLabel = (label: string) => measure(`\n${label}: []`) - 1;
  const measureEntry = (entry: unknown) => measure(JSON.stringify(entry)) + 1;
  return {
    groups: groups.map((group) => {
      const [first] = describeGroups([group]);
      return measureEntry(first);
    }),
    groupLabel: measureLabel(REQUEST_LISTS.GROUPS),
    fileLabel: measureLabel(REQUEST_LISTS.FILES),
    measureFiles: (files) => describeShortened(files).map(measureEntry),
  };
}

/** Digits beyond the first in a list numbered from one. */
export function countExtraDigits(count: number): number {
  let bytes = 0;
  for (let first = DECIMAL_BASE; first <= count; first *= DECIMAL_BASE) {
    bytes += count - first + 1;
  }
  return bytes;
}
