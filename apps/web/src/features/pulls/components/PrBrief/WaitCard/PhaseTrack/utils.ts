import type { GenerationPartsView } from "contract";
import {
  GenerationPhases,
  GenerationStatuses,
  type GenerationPhase,
} from "types/generations";

import {
  MAX_PART_SEGMENTS,
  TRACK_INDEX_BY_PHASE,
  TRACK_PHASES,
} from "./consts";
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
  const notReached = currentIndex === undefined || index > currentIndex;
  if (notReached) {
    return StepStates.NOT_STARTED;
  }
  return index === currentIndex ? StepStates.ACTIVE : StepStates.DONE;
}

/**
 * A segment stands for the parts from `firstPart` up to `endPart`: one part
 * each on a short run, a group of them past the rail's cap. It fills once
 * its last part is done and is active while it holds the next part.
 */
function readSegmentState(
  segment: number,
  segmentCount: number,
  parts: GenerationPartsView,
): StepState {
  const firstPart = Math.floor((segment * parts.total) / segmentCount);
  const endPart = Math.floor(((segment + 1) * parts.total) / segmentCount);
  if (parts.done >= endPart) {
    return StepStates.DONE;
  }
  return parts.done >= firstPart ? StepStates.ACTIVE : StepStates.NOT_STARTED;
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

/** One segment per planned part, grouped past the rail's cap, so a finished part shows on the track. */
function readGenerateSegments(
  state: StepState,
  rawParts: GenerationPartsView | undefined,
): StepState[] {
  const parts = clampParts(rawParts);
  if (parts === undefined) {
    return [state];
  }
  const segmentCount = Math.min(parts.total, MAX_PART_SEGMENTS);
  return Array.from({ length: segmentCount }, (_, segment): StepState => {
    if (state !== StepStates.ACTIVE) {
      return state;
    }
    return readSegmentState(segment, segmentCount, parts);
  });
}

/** The explanation's step is on the track only for a run that writes one. */
function listPhases(input: PhaseTrackInput): readonly GenerationPhase[] {
  const explains =
    input.explainsEveryBrief === true ||
    input.phase === GenerationPhases.EXPLAINING;
  return explains
    ? TRACK_PHASES
    : TRACK_PHASES.filter((phase) => phase !== GenerationPhases.EXPLAINING);
}

/** Each step's state, and its rail's segment states, for where the run is. */
export function deriveTrackSteps(input: PhaseTrackInput): readonly PhaseStep[] {
  const currentIndex = findCurrentIndex(input);

  return listPhases(input).map((phase, index) => {
    const state = readStepState(index, currentIndex);
    const segments =
      phase === GenerationPhases.GENERATING
        ? readGenerateSegments(state, input.parts)
        : [state];
    return { phase, state, segments };
  });
}
