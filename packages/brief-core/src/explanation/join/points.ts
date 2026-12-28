import type { ExplanationAnswer } from "types/explanation";
import type { ExplanationPoint } from "./types";

/** Every change of every part in reading order, the main points of a part first. */
export function listPoints(
  answers: readonly ExplanationAnswer[],
): readonly ExplanationPoint[] {
  return answers.flatMap(({ outcomes, smaller = [] }, index) => {
    const part = index + 1;
    return [
      ...outcomes.map((outcome) => ({ part, outcome })),
      ...smaller.map((change) => ({ part, smaller: change })),
    ];
  });
}
