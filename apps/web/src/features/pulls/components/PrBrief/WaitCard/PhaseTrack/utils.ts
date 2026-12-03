import type { GenerationPartsView } from "contract";
import { GenerationPhases, GenerationStatuses } from "types/generations";

import { TRACK_INDEX_BY_PHASE, TRACK_PHASES } from "./consts";
import {
  StepStates,
  type PhaseStep,
  type PhaseTrackInput,
  type StepState,
} from "./types";

/** A pending run, or a running one whose phase is absent or unknown, has reached no step. */
function findCurrentIndex(input: PhaseTrackInput): number | undefined {
  if (input.status !== GenerationStatuses.RUNNING) {
    return undefined;
  }
  if (input.phase === undefined) {
    return undefined;
  }
  return TRACK_INDEX_BY_PHASE.get(input.phase);
}

function readStepState(
  index: number,
  currentIndex: number | undefined,
): StepState {
  if (currentIndex === undefined || index > currentIndex) {
    return StepStates.NOT_STARTED;
  }
  return index === currentIndex ? StepStates.ACTIVE : StepStates.DONE;
}

function readPartState(part: number, done: number): StepState {
  if (part < done) {
    return StepStates.DONE;
  }
  return part === done ? StepStates.ACTIVE : StepStates.NOT_STARTED;
}

/** Whole parts within range; a total that plans no part reads as no parts known. */
function clampParts(
  parts: GenerationPartsView | undefined,
): GenerationPartsView | undefined {
  if (parts === undefined || !Number.isFinite(parts.total)) {
    return undefined;
  }
  const total = Math.floor(parts.total);
  if (total < 1) {
    return undefined;
  }
  const done = Number.isNaN(parts.done) ? 0 : Math.floor(parts.done);
  return { done: Math.min(Math.max(done, 0), total), total };
}

/** One segment per planned part, so a finished part shows on the track. */
function readGenerateSegments(
  state: StepState,
  rawParts: GenerationPartsView | undefined,
): StepState[] {
  const parts = clampParts(rawParts);
  if (parts === undefined) {
    return [state];
  }
  return Array.from({ length: parts.total }, (_, part): StepState => {
    if (state !== StepStates.ACTIVE) {
      return state;
    }
    return readPartState(part, parts.done);
  });
}

/** Each step's state, and its rail's segment states, for where the run is. */
export function deriveTrackSteps(input: PhaseTrackInput): readonly PhaseStep[] {
  const currentIndex = findCurrentIndex(input);

  return TRACK_PHASES.map((phase, index) => {
    const state = readStepState(index, currentIndex);
    const segments =
      phase === GenerationPhases.GENERATING
        ? readGenerateSegments(state, input.parts)
        : [state];
    return { phase, state, segments };
  });
}
