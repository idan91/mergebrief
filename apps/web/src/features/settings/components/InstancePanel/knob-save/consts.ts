import type { TranslationKey } from "i18n";
import { FullRegenerations, type FullRegeneration } from "types";

export const MS_PER_SECOND = 1000;
/** A timer's field takes seconds to the millisecond, so three decimals at most. */
export const TIMER_DECIMALS = 3;

export const WHOLE_NUMBER = /^\d+$/;
export const PLAIN_DECIMAL = /^(\d+\.?\d*|\.\d+)$/;
/** Seconds as digits, with an optional fraction after a point. */
export const SECONDS_TEXT = /^(\d*)(?:\.(\d*))?$/;
export const NONZERO_DIGIT = /[1-9]/;

/** The word as a sentence carries it. A catalog key is camelCase, so a stored word never forms one. */
export const FULL_REGENERATION_WORD_KEYS = {
  [FullRegenerations.ALWAYS]: "instance.knobs.fullRegeneration.word.always",
  [FullRegenerations.ON_MODEL_SWAP]:
    "instance.knobs.fullRegeneration.word.onModelSwap",
  [FullRegenerations.NEVER]: "instance.knobs.fullRegeneration.word.never",
} as const satisfies Record<FullRegeneration, TranslationKey>;
