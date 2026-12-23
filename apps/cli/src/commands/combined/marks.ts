import {
  CombinedVisualChanges,
  type CombinedVisualChange,
} from "types/combined";
import { z } from "zod/v4";

const MARKS = {
  [CombinedVisualChanges.ADDED]: "+",
  [CombinedVisualChanges.REMOVED]: "-",
  [CombinedVisualChanges.CHANGED]: "~",
} satisfies Record<CombinedVisualChange, string>;

/** A mark this version does not know reads as no mark. */
export const changeSchema = z
  .enum(CombinedVisualChanges)
  .optional()
  .catch(undefined);

export function markLine(
  change: CombinedVisualChange | undefined,
  text: string,
): string {
  return `${change ? MARKS[change] : " "} ${text}`;
}
