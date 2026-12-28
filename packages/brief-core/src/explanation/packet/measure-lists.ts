import { measureInput } from "./render";
import { REQUEST_LIMITS, renderRequest } from "./request";
import type { ExplanationInputMeter, RequestGroup } from "./types";

/** Wider than the changed lines of any file. */
const WIDEST_COUNT = 10_000_000;

interface ListedEntry {
  readonly groups?: readonly RequestGroup[];
  readonly paths?: readonly string[];
}

function measureRequest(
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

/** The most that naming these in its lists adds to a part. */
export function measureEntry(
  entry: ListedEntry,
  meter: ExplanationInputMeter,
): number {
  return measureRequest(entry, meter) - measureRequest({}, meter) + 1;
}

/** The largest entries of the list of files named without their rows, as many as it has room for. */
export function keepLargest(sizes: readonly number[]): readonly number[] {
  const largestFirst = sizes.toSorted((first, next) => next - first);
  return largestFirst.slice(0, REQUEST_LIMITS.SHORTENED_FILES);
}
