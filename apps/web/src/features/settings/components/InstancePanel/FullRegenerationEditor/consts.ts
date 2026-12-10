import { FullRegenerations, type FullRegeneration } from "types";

/** The words in the order the menu lists them: most regeneration first. */
export const FULL_REGENERATION_ORDER: readonly FullRegeneration[] = [
  FullRegenerations.ALWAYS,
  FullRegenerations.ON_MODEL_SWAP,
  FullRegenerations.NEVER,
];
