import { GENERATOR_SETTING_KEY } from "generators/generator-settings";
export const COMBINED_SETTING_KEY = "combined-policy";
export const COMBINED_SETTING_KEYS = [
  COMBINED_SETTING_KEY,
  GENERATOR_SETTING_KEY,
];
export const TOKENS_PER_RATE = 1_000_000n;
export const MAX_REPOSITORIES = 1000;
export const SCOPES = [
  "instance",
  "repository",
  "caller",
  "pullRequest",
  "provider",
] as const;
