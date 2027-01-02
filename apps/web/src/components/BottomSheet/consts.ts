/**
 * Marks the control a BottomSheet focuses on open. Runtime reads it through
 * this selector; it is neither a test nor a styling hook.
 */
export const SHEET_FOCUS_SELECTOR = "[data-sheet-focus]";

/**
 * Marks a sheet playing its exit: still in the page, inert, its `close` not
 * yet run. Runtime reads it through this selector; it is neither a test nor
 * a styling hook.
 */
export const LEAVING_SHEET_SELECTOR = "[data-sheet-leaving]";

/** How far the handle's drag has pulled the sheet down; the stylesheet translates by it. */
export const SHEET_DRAG_PROPERTY = "--bottom-sheet-drag";

/** A press that travels less than this is a tap on the handle, not a drag. */
export const DRAG_SLOP_PX = 4;

/** A release past this share of the sheet's height sends it down a step. */
export const DISMISS_DISTANCE_RATIO = 0.25;

/** A release faster than this sends the sheet the way it was moving, however short the drag. */
export const FLICK_VELOCITY_PX_PER_MS = 0.5;

/** An upward release past this raises a half sheet to full height. */
export const EXPAND_DISTANCE_PX = 24;

/** A pointer that held still this long before the release carries no speed. */
export const VELOCITY_STALE_MS = 100;
