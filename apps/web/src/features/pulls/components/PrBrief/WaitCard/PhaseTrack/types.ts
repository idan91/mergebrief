import type { GenerationPartsView } from "contract";
import type { ValueOf } from "types";
import type { GenerationPhase } from "types/generations";

export const StepStates = {
  DONE: "done",
  ACTIVE: "active",
  NOT_STARTED: "not-started",
} as const;
export type StepState = ValueOf<typeof StepStates>;

/** What the steps derive from. */
export interface PhaseTrackInput {
  readonly status: "pending" | "running";
  /** The wire phase, an open string: one outside the vocabulary starts no step. */
  readonly phase: string | undefined;
  readonly parts: GenerationPartsView | undefined;
  /** Writing the high-level explanation is a step of this run. */
  readonly explainsEveryBrief?: boolean | undefined;
}

/** One step of the track: its phase, its state, and one state per segment of its rail. */
export interface PhaseStep {
  readonly phase: GenerationPhase;
  readonly state: StepState;
  readonly segments: readonly StepState[];
}
