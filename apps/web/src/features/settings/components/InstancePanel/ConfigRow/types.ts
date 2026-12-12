import type { ValueOf } from "types";

/** How a read-only row lays out: a line in a list, or one cell of a row of figures. */
export const ConfigRowLayouts = {
  LINE: "line",
  FIGURE: "figure",
} as const;
export type ConfigRowLayout = ValueOf<typeof ConfigRowLayouts>;
