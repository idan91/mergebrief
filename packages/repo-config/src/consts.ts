import type { ValueOf } from "types/utils";

export const REPO_CONFIG_DIR = ".mergebrief";

export const RepoConfigPaths = {
  INSTRUCTIONS: ".mergebrief/instructions.md",
  SETTINGS: ".mergebrief/settings.yaml",
  POLICY: ".mergebrief/policy.yaml",
} as const;

// --- Budget caps; schema constants, versioned with the schema. Byte caps
// are UTF-8 byte length; char caps are string length. Boundaries are
// inclusive: == cap applies, cap+1 is over-budget.

export const SETTINGS_MAX_BYTES = 4 * 1024;
export const POLICY_MAX_BYTES = 32 * 1024;
export const CRITERIA_MAX_CHARS = 4000;
export const IMPLICATION_MAX_CHARS = 500;
export const MAX_CUSTOM_ATTRIBUTES = 20;
export const MAX_TRUSTED_BOTS = 32;
export const GITHUB_LOGIN_MAX_CHARS = 39;
export const BUDGET_WARN_FRACTION = 0.8;

/** A GitHub login, with the `[bot]` suffix a GitHub App bot carries or without it (`Copilot`). */
export const TRUSTED_BOT_LOGIN_PATTERN = new RegExp(
  `^[A-Za-z0-9-]{1,${GITHUB_LOGIN_MAX_CHARS}}(\\[bot\\])?$`,
  "i",
);

/** Charset-legal names that would shadow an object's own prototype members. */
export const UNSAFE_ATTRIBUTE_NAMES = ["constructor", "prototype"] as const;

/**
 * Per-file outcome vocabulary. `fetch-failed` is stamped by the worker
 * (fail-open on a GitHub 5xx), never by validation; it lives here so the
 * whole vocabulary has one home.
 */
export const RepoConfigOutcomes = {
  APPLIED: "applied",
  ABSENT: "absent",
  INVALID: "invalid",
  OVER_BUDGET: "over-budget",
  FETCH_FAILED: "fetch-failed",
} as const;

export type RepoConfigOutcome = ValueOf<typeof RepoConfigOutcomes>;
