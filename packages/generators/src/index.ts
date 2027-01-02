/**
 * ENTRY POINT: the generators package's main export (`package.json`
 * `exports["."]`). Everything importable from `"generators"` is re-exported
 * here, grouped by the folder it lives in. Map + glossary: `AGENTS.md`.
 *
 * The package: structured generation,
 * `(schema, system, user) → object valid against the schema`, behind one
 * `Generator` contract, with six interchangeable adapters.
 */

// --- contract/: what an adapter IS -----------------------------------------
export {
  type Generator,
  type GenerateRequest,
  type Logger,
  type ScreenedAttempt,
  type TokenUsage,
} from "./contract/generator";
export { GeneratorWarningKinds, type GeneratorWarning } from "./contract/types";
export { type Anchor, type Generation } from "./contract/generation";
export {
  ConfigErrorReasons,
  GeneratorError,
  GeneratorErrorKinds,
  type ConfigError,
  type ConfigErrorReason,
  type ConfigRefusal,
  type GeneratorErrorKind,
} from "./contract/errors";

// --- config/: how an instance CHOOSES an adapter ---------------------------
export {
  createGenerator,
  type CreateGeneratorDeps,
  type HandedApiKey,
  type PlainHttpWarning,
} from "./config/registry";
export {
  defaultGeneratorConfig,
  type GeneratorConfig,
} from "./config/generator-config";
export { loadGeneratorConfig, loadGeneratorConfigFile } from "./config/loader";
export {
  applyDefaultConfigPath,
  RUNTIME_MARKER_VAR,
} from "./config/instancePolicy";
export {
  listMovedVariables,
  MOVED_GENERATOR_VARIABLES,
} from "./config/moved-variables";
export { validateRetentionBlock } from "./config/retention";
export {
  ContextSourceTypes,
  DEFAULT_CONTEXT_SOURCES,
  DEFAULT_JIRA_EMAIL_ENV,
  DEFAULT_JIRA_TOKEN_ENV,
  DEFAULT_NOTION_TOKEN_ENV,
  JIRA_SITE,
  type ContextSourceType,
  type ContextSourcesConfig,
} from "./config/context-sources";
export { DEFAULT_LINK_FETCH } from "./config/link-fetch";
export { type TrackerConfig } from "./config/trackers";

// --- adapters/: the bare client a probe script calls -----------------------
export { createAnthropicClient } from "./adapters/anthropic";

// --- validation/: what every adapter's OUTPUT passes through ---------------
export {
  dumpFailure,
  FAILURE_DUMP_SUFFIX,
  type FailureDump,
} from "./validation/failure-dump";
export {
  runWithSchemaFloor,
  type RunWithSchemaFloorArgs,
} from "./validation/enforceSchema";
export { salvageDroppableEnums } from "./validation/enumRecovery";
export {
  enumPreservingJsonSchema,
  parseStructuredText,
  toStrictJsonSchema,
} from "./validation/jsonSchema";

// --- model-list/: what a provider's key can use ----------------------------
export { findDefaultModel, listProviderModels } from "./model-list";
export { arrangeStoredModels } from "./model-list/logic/stored-models";
export {
  ModelListFailureKinds,
  type ModelListFailure,
  type ProviderModel,
  type ProviderModelList,
  type StoredProviderModel,
} from "./model-list/types";

// --- harness/: how the CLI adapters RUN local binaries ---------------------
export { redactSecrets } from "./harness/redact";
