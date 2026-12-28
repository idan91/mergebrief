import { GENERATOR_SETTING_KEY } from "generators/generator-settings";
export const EXPLANATION_SETTING_KEY = "explanation-policy";
export const EXPLANATION_SETTING_KEYS = [
  EXPLANATION_SETTING_KEY,
  GENERATOR_SETTING_KEY,
];
export const MAX_REPOSITORIES = 1000;
export const EXPLANATION_INPUT_TOKENS = 400_000;
const ANSWER_TOKENS = 8_000;
const REASONING_TOKENS = 8_000;
export const EXPLANATION_OUTPUT_TOKENS = ANSWER_TOKENS + REASONING_TOKENS;
/** The most one request may take. */
export const EXPLANATION_TIMEOUT_MS = 300_000;
/** The most an explanation in parts may take, its last request included. */
export const SPLIT_EXPLANATION_TIMEOUT_MS = 600_000;
