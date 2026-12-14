/** How long the field waits after the last keystroke before it asks its source. */
export const SEARCH_DEBOUNCE_MS = 250;

/** The query-key segment that parts a source's search pages from its other reads. */
export const SEARCH_PAGES_KEY = "dropdown-search";

/** A row's height before it is measured: an option's, and a group header's. */
export const OPTION_ESTIMATE_PX = 36;
export const GROUP_HEADER_ESTIMATE_PX = 30;

/** Rows mounted past each edge of the list's window. */
export const ROW_OVERSCAN = 1;

/** The gap between absolutely positioned options, matching the ordinary list at default text size. */
export const ROW_GAP_PX = 4;

/** The widths the loading rows' bars cycle through, so they read as lines of text. */
export const LOADING_BAR_WIDTHS = [
  "62%",
  "44%",
  "71%",
  "53%",
  "38%",
  "66%",
  "49%",
  "58%",
  "41%",
  "69%",
] as const;

/** Loaded pages stay fresh until their caller invalidates the source: a refetch replays every one. */
export const SEARCH_PAGES_STALE_MS = Number.POSITIVE_INFINITY;

/** Where the end watch looks until the reader scrolls: at the list's own edge. */
export const END_WATCH_EDGE_MARGIN = "0px";

/** Where it looks after: one list height past the lower edge, ahead of the end. */
export const END_WATCH_AHEAD_MARGIN = "0px 0px 100% 0px";
