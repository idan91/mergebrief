import type { TranslationKey } from "i18n";
import { GenerationPhases, type GenerationPhase } from "types/generations";

import { StepStates, type StepState } from "./types";

/** The order a run moves through its phases, which is the track's left to right. */
export const TRACK_PHASES: readonly GenerationPhase[] = [
  GenerationPhases.FETCHING,
  GenerationPhases.REDACTING,
  GenerationPhases.GENERATING,
  GenerationPhases.WRITING,
  GenerationPhases.EXPLAINING,
];

/** Read through a Map: the wire phase is an open string, and a Record would answer `constructor`. */
export const TRACK_INDEX_BY_PHASE: ReadonlyMap<string, number> = new Map(
  TRACK_PHASES.map((phase, index) => [phase, index]),
);

/** Generation is most of a run, so its step takes most of the track. */
export const STEP_WEIGHTS: Record<GenerationPhase, number> = {
  [GenerationPhases.FETCHING]: 1,
  [GenerationPhases.REDACTING]: 1,
  [GenerationPhases.GENERATING]: 4,
  [GenerationPhases.WRITING]: 1,
  [GenerationPhases.EXPLAINING]: 2,
};

export const STEP_LABEL_KEYS: Record<GenerationPhase, TranslationKey> = {
  [GenerationPhases.FETCHING]: "pulls.wait.track.step.fetching",
  [GenerationPhases.REDACTING]: "pulls.wait.track.step.redacting",
  [GenerationPhases.GENERATING]: "pulls.wait.track.step.generating",
  [GenerationPhases.WRITING]: "pulls.wait.track.step.writing",
  [GenerationPhases.EXPLAINING]: "pulls.wait.track.step.explaining",
};

export const STEP_STATE_KEYS: Record<StepState, TranslationKey> = {
  [StepStates.DONE]: "pulls.wait.track.state.done",
  [StepStates.ACTIVE]: "pulls.wait.track.state.active",
  [StepStates.NOT_STARTED]: "pulls.wait.track.state.notStarted",
};

/** A longer run groups its parts: past this count a segment is too narrow to read, and on a phone has no width left. */
export const MAX_PART_SEGMENTS = 12;
