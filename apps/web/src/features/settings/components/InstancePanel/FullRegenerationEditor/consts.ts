import type { TranslationKey } from "i18n";
import { FullRegenerations, type FullRegeneration } from "types";

/** The words in the order the menu lists them: most regeneration first. */
export const FULL_REGENERATION_ORDER: readonly FullRegeneration[] = [
  FullRegenerations.ALWAYS,
  FullRegenerations.ON_MODEL_SWAP,
  FullRegenerations.NEVER,
];

/** A catalog key is camelCase, so a stored word never forms one. */
export const FULL_REGENERATION_OPTION_KEYS = {
  [FullRegenerations.ALWAYS]: "instance.knobs.fullRegeneration.option.always",
  [FullRegenerations.ON_MODEL_SWAP]:
    "instance.knobs.fullRegeneration.option.onModelSwap",
  [FullRegenerations.NEVER]: "instance.knobs.fullRegeneration.option.never",
} as const satisfies Record<FullRegeneration, TranslationKey>;
