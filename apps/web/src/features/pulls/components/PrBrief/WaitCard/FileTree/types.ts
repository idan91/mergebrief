import type { CSSProperties } from "react";

/** A tree row's style: its depth below the tree's top level, which indents it. */
export interface TreeRowStyle extends CSSProperties {
  "--tree-depth": number;
}

/** The block-axis edges of a box in the viewport, as a `DOMRect` carries them. */
export interface BlockEdges {
  readonly top: number;
  readonly bottom: number;
}
