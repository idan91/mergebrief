import { measureInput } from "./render";
import { REQUEST_LIMITS, renderRequest } from "./request";
import type { ExplanationInputMeter, RequestGroup } from "./types";

/** Wider than the changed lines of any file. */
const WIDEST_COUNT = 10_000_000;

interface ListedEntry {
  readonly groups?: readonly RequestGroup[];
  readonly paths?: readonly string[];
}

/** What naming these adds to a request. */
function measureEntry(
  { groups = [], paths = [] }: ListedEntry,
  meter: ExplanationInputMeter,
): number {
  const shortened = paths.map((path) => ({
    path,
    added: WIDEST_COUNT,
    removed: WIDEST_COUNT,
  }));
  const request = { title: "", description: "", repo: "", groups, shortened };
  const tokens = measureInput(renderRequest(request, [], []), meter);
  return tokens ?? Infinity;
}

function sumLargest(sizes: readonly number[], count: number): number {
  const largest = sizes.toSorted((first, next) => next - first).slice(0, count);
  return largest.reduce((sum, size) => sum + size, 0);
}

/** The most room the lists of one part can take: its change groups, and the files it names without their rows. */
export function measureLists(
  groups: readonly RequestGroup[],
  paths: readonly string[],
  meter: ExplanationInputMeter,
): number {
  const empty = measureEntry({}, meter);
  const measure = (entry: ListedEntry) =>
    measureEntry(entry, meter) - empty + 1;
  const grouped = groups.map((group) => measure({ groups: [group] }));
  const named = paths.map((path) => measure({ paths: [path] }));
  const total =
    sumLargest(grouped, REQUEST_LIMITS.GROUPS) +
    sumLargest(named, REQUEST_LIMITS.SHORTENED_FILES);
  return total;
}
