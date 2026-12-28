import {
  ExplanationVisualChanges,
  type ExplanationVisualChange,
} from "types/explanation";
import { z } from "zod/v4";

const MARKS = {
  [ExplanationVisualChanges.ADDED]: "+",
  [ExplanationVisualChanges.REMOVED]: "-",
  [ExplanationVisualChanges.CHANGED]: "~",
} satisfies Record<ExplanationVisualChange, string>;

/** A mark this version does not know reads as no mark. */
export const changeSchema = z
  .enum(ExplanationVisualChanges)
  .optional()
  .catch(undefined);

export function markLine(
  change: ExplanationVisualChange | undefined,
  text: string,
): string {
  return `${change ? MARKS[change] : " "} ${text}`;
}
