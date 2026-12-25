import { SaveEffects, type SaveEffect } from "types/instance-settings";
import { ExplanationModes, type ExplanationPolicy } from "./types";

function isSameChoice(previous: unknown, next: unknown) {
  return JSON.stringify(previous) === JSON.stringify(next);
}

function coversMore(previous: ExplanationPolicy, next: ExplanationPolicy) {
  if (next.allRepositories) {
    return !previous.allRepositories;
  }
  // A named repository also covers pull requests imported by URL.
  if (previous.allRepositories) {
    return next.repositories.length > 0;
  }
  const covered = new Set(previous.repositories);
  return next.repositories.some((id) => !covered.has(id));
}

/** Whatever can start more runs, or send code to another model, loosens. */
export function decideExplanationEffect(
  previous: ExplanationPolicy | undefined,
  next: ExplanationPolicy,
): SaveEffect {
  if (isSameChoice(previous, next)) {
    return SaveEffects.NEITHER;
  }
  if (next.mode === ExplanationModes.OFF) {
    return SaveEffects.TIGHTENING;
  }
  if (!previous || previous.mode === ExplanationModes.OFF) {
    return SaveEffects.LOOSENING;
  }
  const becomesAutomatic =
    next.mode === ExplanationModes.AUTOMATIC && previous.mode !== next.mode;
  const loosens =
    becomesAutomatic ||
    !isSameChoice(previous.route, next.route) ||
    coversMore(previous, next);
  return loosens ? SaveEffects.LOOSENING : SaveEffects.TIGHTENING;
}
