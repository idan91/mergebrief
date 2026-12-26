import { GENERATOR_SETTING_KEY } from "generators/generator-settings";
export const COMBINED_SETTING_KEY = "combined-policy";
export const COMBINED_SETTING_KEYS = [
  COMBINED_SETTING_KEY,
  GENERATOR_SETTING_KEY,
];
export const MAX_REPOSITORIES = 1000;
/** An API request counts one token per byte, so its real use is well under half of this. */
export const COMBINED_INPUT_TOKENS = 272_000;
const ANSWER_TOKENS = 8_000;
const REASONING_TOKENS = 8_000;
export const COMBINED_OUTPUT_TOKENS = ANSWER_TOKENS + REASONING_TOKENS;
export const COMBINED_TIMEOUT_MS = 300_000;
