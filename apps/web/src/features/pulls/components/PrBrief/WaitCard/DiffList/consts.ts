/** How far above or below the viewport an open file starts colouring its diff. */
export const COLOUR_MARGIN_PX = 800;

/** A scroll that lands an element's top under the pinned track with no motion: collapsing a file never animates. */
export const INSTANT_TO_START = {
  block: "start",
  behavior: "instant",
} as const;
