import { type LeftoverKind, LeftoverKinds } from "./types";

/** Which leftovers the banner speaks of; it draws only when one count is over zero. */
export function pickLeftoverKind(
  lineCount: number,
  variableCount: number,
): LeftoverKind {
  if (variableCount === 0) {
    return LeftoverKinds.LINES;
  }
  if (lineCount === 0) {
    return LeftoverKinds.VARIABLES;
  }
  return LeftoverKinds.MIXED;
}
