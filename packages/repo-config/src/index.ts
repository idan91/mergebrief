/**
 * ENTRY POINT (`package.json` `exports["."]`). Everything importable from
 * `"repo-config"` is re-exported here, grouped by the module it lives in.
 * The one subpath, `repo-config/consts`, is what a browser bundle imports:
 * this entry holds the validator and its YAML reader. Map + invariants:
 * `AGENTS.md`.
 *
 * The package: the `.mergebrief/` repo-local config surface. Zod schemas +
 * budget caps + the pure, source-agnostic `validateRepoConfig` (reject-whole,
 * collision resolution, outcome model) that the generator consumes.
 */

// --- consts.ts: fixed paths, caps, vocabulary, outcome map ------------------
export {
  ATTRIBUTE_NAME_PATTERN,
  INSTRUCTIONS_BUDGET_BYTES,
  PARKED_ATTRIBUTE_CANDIDATES,
  POLICY_MAX_BYTES,
  RepoConfigOutcomes,
  RepoConfigPaths,
  RESERVED_ATTRIBUTE_WORDS,
  SETTINGS_MAX_BYTES,
} from "./consts";

// --- schemas.ts: the inferred settings types -------------------------------
export { type CustomAttribute, type RepoSettingsV1 } from "./schemas";

// --- validate.ts: the pure validation contract ------------------------------
export {
  validateRepoConfig,
  type RepoConfigFileInput,
  type RepoConfigFileOutcome,
  type ValidatedRepoPolicy,
} from "./validate";

// --- trusted-bots.ts: the settings.yaml bot allow-list check ----------------
export { isTrustedBot } from "./trusted-bots";

// --- origin.ts: the brief.repo_config artifact contract ---------------------
export {
  repoConfigArtifactSchema,
  repoConfigOriginSchema,
  type FiredCustomAttribute,
  type RepoConfigArtifact,
} from "./origin";
