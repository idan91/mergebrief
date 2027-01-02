/**
 * Marks the one link in an inbox row that opens its brief; a row holds other
 * links beside it. Runtime reads it through `ROW_LINK_SELECTOR` to hand that
 * link the cursor's focus; it is neither a test nor a styling hook.
 */
export const ROW_LINK_ATTRIBUTE = "data-row-link";

/** Matches a row's link to its brief. */
export const ROW_LINK_SELECTOR = `[${ROW_LINK_ATTRIBUTE}]`;

/** The rows of both lists, in the order the cursor counts them. */
export const ROW_SELECTOR = ":scope > ol > li";

/** The longest pause between the clicks of a double click, at the common system default. */
export const DOUBLE_CLICK_MS = 500;

/** How far apart the two clicks may land, wide enough for a finger's double tap. */
export const DOUBLE_CLICK_REACH_PX = 24;

/**
 * How long the pointer or focus rests on a row before its brief starts to
 * load: past the time a pointer takes to cross a row on its way elsewhere.
 */
export const ROW_PRELOAD_DELAY_MS = 150;
