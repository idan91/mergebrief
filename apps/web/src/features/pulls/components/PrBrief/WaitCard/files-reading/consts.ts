/**
 * A PR diff of this many rows or fewer opens every file; a larger one starts
 * collapsed, so first paint never builds more table rows than this.
 */
export const OPEN_BY_DEFAULT_ROW_BUDGET = 5000;

/** How far under the pinned track the reading line sits: the file crossing it is the current one. */
export const READING_LINE_OFFSET_PX = 24;

export const FILTER_FOCUS_KEY = "/";
export const NEXT_FILE_KEY = "j";
export const PREVIOUS_FILE_KEY = "k";
export const DIFF_VIEW_KEY = "d";

/** Leads every file row's DOM id, so the id never meets another on the page. */
export const FILE_ROW_ID_PREFIX = "wait-file-";

/** A scroll that lands an element's top at the reading line with no motion: a key-driven move never animates. */
export const INSTANT_TO_START = {
  block: "start",
  behavior: "instant",
} as const;
