import type { ValueOf } from "./utils";

/** Provider vocabulary. */
export const Providers = {
  ANTHROPIC: "anthropic",
  CLAUDE_CODE: "claude-code",
  CODEX: "codex",
  CURSOR: "cursor",
  OPENAI: "openai",
  OPENROUTER: "openrouter",
} as const;
export type Provider = ValueOf<typeof Providers>;

/**
 * Effort; the normalized, cross-provider reasoning-effort knob. Each adapter
 * maps it to its provider's own setting (Anthropic `output_config.effort`,
 * OpenAI `reasoning_effort`, …); a provider without the concept ignores it.
 */
export const Efforts = {
  LOW: "low",
  MEDIUM: "medium",
  HIGH: "high",
} as const;
export type Effort = ValueOf<typeof Efforts>;

/**
 * Cross-revision regeneration policy: whether a new revision's brief anchors
 * to the previous one. `never` (the DEFAULT, applied at the worker's
 * consumption site like effort's) = always anchored; `on-model-swap` = fresh
 * restart only when the previous brief's stamped provider/model differs from
 * the current config; `always` = kill-switch, every generation fresh (also
 * the eval baseline-compat mode).
 */
export const FullRegenerations = {
  ALWAYS: "always",
  ON_MODEL_SWAP: "on-model-swap",
  NEVER: "never",
} as const;
export type FullRegeneration = ValueOf<typeof FullRegenerations>;

/** An `_ABOVE` bound is exclusive; `MIN_` and `MAX_` bounds are inclusive. */
export const GeneratorKnobLimits = {
  MIN_DETAIL_CONCURRENCY: 1,
  HUGE_SPAN_RATIO_ABOVE: 0,
  MAX_HUGE_SPAN_RATIO: 1,
  TIMEOUT_ABOVE_MS: 0,
  /** The longest delay a Node timer holds; a longer one fires at once. */
  MAX_TIMEOUT_MS: 2_147_483_647,
} as const;
