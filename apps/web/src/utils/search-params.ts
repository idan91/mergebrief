import { parseSearchWith } from "@tanstack/react-router";

/**
 * One search value read as JSON, except a number that would not print back as
 * the text it came from: an inbox search for `1e5` or `007` stays that text.
 */
function parseSearchValue(value: string): unknown {
  const parsed: unknown = JSON.parse(value);
  const lossy = typeof parsed === "number" && String(parsed) !== value;

  return lossy ? value : parsed;
}

/** The router's search parse: TanStack's JSON reading, minus lossy numbers. */
export const parseRouteSearch = parseSearchWith(parseSearchValue);
