export const COMBINED_SETTING_KEY = "combined-policy";
export const TOKENS_PER_RATE = 1_000_000n;
export const MAX_REPOSITORIES = 1000;
export const SCOPES = [
  "instance",
  "repository",
  "caller",
  "pullRequest",
  "provider",
] as const;
