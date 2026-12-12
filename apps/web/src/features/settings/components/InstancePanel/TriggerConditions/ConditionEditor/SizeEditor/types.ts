import type { ValueOf } from "types";

/** The two ends of a size bound, as the stored block names them. */
export const BoundEnds = {
  MIN: "min",
  MAX: "max",
} as const;
export type BoundEnd = ValueOf<typeof BoundEnds>;

/** A typed bound: a whole number, none, or text the save would refuse. */
export type TypedBound =
  | { readonly ok: true; readonly bound: number | undefined }
  | { readonly ok: false };
