/**
 * A PR diff of this many rows or fewer opens every file; a larger one starts
 * collapsed, so first paint never builds more table rows than this.
 */
export const OPEN_BY_DEFAULT_ROW_BUDGET = 5000;

/** How far ahead of the viewport an open file starts colouring its diff. */
export const COLOUR_ROOT_MARGIN = "800px 0px";
