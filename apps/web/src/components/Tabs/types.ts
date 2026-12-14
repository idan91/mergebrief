import type { ValueOf } from "types/utils";

/** How a tablist sits: a row over its panel, or a side rail beside it. */
export const TabsVariants = {
  UNDERLINE: "underline",
  SEGMENTED: "segmented",
  RAIL: "rail",
} as const;
export type TabsVariant = ValueOf<typeof TabsVariants>;

/** A box's two edges along the row, in viewport pixels. */
export interface InlineSpan {
  readonly start: number;
  readonly end: number;
}
