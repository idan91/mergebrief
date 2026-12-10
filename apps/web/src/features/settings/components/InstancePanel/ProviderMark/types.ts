import type { ValueOf } from "types";

/** The box a mark sits in: a list row's, or a control's beside its text. */
export const ProviderMarkSizes = {
  ROW: "row",
  INLINE: "inline",
} as const;
export type ProviderMarkSize = ValueOf<typeof ProviderMarkSizes>;
