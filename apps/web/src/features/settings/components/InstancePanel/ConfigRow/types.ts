import type { ValueOf } from "types";

/** How a read-only row lays out in the setting's list or table. */
export const ConfigRowLayouts = {
  TABLE: "table",
  LINE: "line",
  FIGURE: "figure",
} as const;
export type ConfigRowLayout = ValueOf<typeof ConfigRowLayouts>;
