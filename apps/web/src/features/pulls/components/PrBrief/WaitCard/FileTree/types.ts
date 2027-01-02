import type { CSSProperties } from "react";

export interface TreeRowStyle extends CSSProperties {
  "--tree-depth": number;
}

export interface TreePrefixStyle extends CSSProperties {
  "--prefix-floor": number;
}

export interface BlockEdges {
  readonly top: number;
  readonly bottom: number;
}
