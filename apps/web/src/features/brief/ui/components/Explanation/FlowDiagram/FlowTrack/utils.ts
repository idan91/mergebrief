import type { FlowStep } from "types/explanation";

export interface PlacedStep {
  step: FlowStep;
  /** Its own column, counted from one. */
  column: number;
  /** The columns free under it, up to the next step with a branch. */
  room: number;
}

export function placeSteps(steps: readonly FlowStep[]): readonly PlacedStep[] {
  return steps.map((step, index) => {
    const next = steps.findIndex((later, at) => at > index && later.branch);
    const end = next < 0 ? steps.length : next;
    return { step, column: index + 1, room: end - index };
  });
}
