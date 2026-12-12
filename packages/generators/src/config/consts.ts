import { Runtimes } from "types/runtime";

/**
 * SHOUT_CASE env-var identifier. Anything else is refused with a FIXED
 * message: a misconfiguration that pastes the key VALUE into `apiKeyEnv`
 * must never see that value echoed into errors or logs, and real tokens
 * (`ntn_…`, `secret_…`) are lowercase, so lowercase names are refused too.
 * Every by-NAME credential field in the instance config shares it.
 */
export const ENV_VAR_NAME = /^[A-Z_][A-Z0-9_]*$/;

/** The instance config a process reads from its workspace root when `MERGEBRIEF_CONFIG` is unset. */
export const DEFAULT_CONFIG_FILE = "mergebrief.config.yaml";

/** The `RUNTIME_MARKER_VAR` value the compose worker image bakes. */
export const COMPOSE_WORKER_RUNTIME = Runtimes.COMPOSE_WORKER;

/**
 * Each API provider's own host root, used when the Instance config sets no
 * `baseUrl`. Here, apart from the adapters, so a reader that loads no SDK can
 * name a provider's host.
 */
export const DEFAULT_ANTHROPIC_BASE_URL = "https://api.anthropic.com";
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
