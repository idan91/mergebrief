import type { ValueOf } from "types/utils";

export const ToolbarButtonVariants = {
  BOXED: "boxed",
  GHOST: "ghost",
  /** The ghost's 32px box with a resting edge: the reading toolbar's controls. */
  OUTLINED: "outlined",
} as const;
export type ToolbarButtonVariant = ValueOf<typeof ToolbarButtonVariants>;
