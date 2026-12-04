/** The count and the root's name while the diff loads, as wide as the text they stand for. */
export const COUNT_WIDTH = "4rem";
export const ROOT_WIDTH = "7.5rem";

/**
 * Names a control that shows, unavailable, while the diff loads. Written on
 * the control or on the box around it, and read by the list that lands to
 * keep a waiting reader on the same control.
 */
export const TOOLBAR_CONTROL_ATTRIBUTE = "data-control";

export const ToolbarControls = {
  VIEW: "view",
  TOGGLE_ALL: "toggle-all",
} as const;
