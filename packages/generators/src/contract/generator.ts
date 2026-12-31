import type { Effort } from "types/generator-config";
import type { z } from "zod/v4";
import type { Generation } from "./generation";
import type { GeneratorWarningSink } from "./types";

export type Logger = (message: string) => void;

/**
 * Token counts for ONE provider request, in that provider's own accounting:
 * Anthropic's and claude-code's `inputTokens` EXCLUDE cache reads and writes,
 * OpenAI-compatible ones INCLUDE cache reads, cursor-agent's are unverified.
 */
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  /** 0 when unreported. */
  cacheReadTokens: number;
  /** Absent when unreported. */
  cacheWriteTokens?: number;
  /** Absent when unreported: a reported 0 means the effort was not honored. */
  reasoningTokens?: number;
  /** The provider's list-price figure for the request, not a metered charge. Absent when unreported. */
  costUsd?: number;
  contextWindowTokens?: number;
  maxOutputTokens?: number;
}

export interface GenerateRequest<S extends z.ZodType> {
  schema: S;
  system: string;
  user: string;
  /** Text a run's requests share, sent before `user` as a cached first block; an adapter without blocks prepends it. */
  userPrefix?: string;
  effort: Effort;
  label: string;
  /** Array fields whose invalid elements may be dropped instead of failing. */
  salvageFields?: readonly string[];
  /** The most output tokens wanted; anthropic and claude cap it at the model's ceiling, the OpenAI-compatible adapters send none. */
  maxOutputTokens?: number;
  /** Aborting rejects untouched: no salvage, no feedback retry, no dump. */
  signal?: AbortSignal;
  log?: Logger;
  /**
   * Once per provider request reporting usage, retries included; claude-code
   * and cursor report once per CLI run, codex never. It must not throw.
   */
  onUsage?: (usage: TokenUsage) => void;
  /** The answer started, so `userPrefix` is cached. Some adapters never tell. */
  onResponseStart?: () => void;
  /** Once per degradation this generation survived; the `log` line still fires. */
  onWarning?: GeneratorWarningSink;
  /** Masks values the caller holds secret in model output written to a failure dump. */
  redact?: (text: string) => string;
  /**
   * Runs on every attempt's output before validation, salvage, a warning or
   * the feedback retry; a throw ends the generation with that error.
   */
  screenAttempt?: (attempt: ScreenedAttempt) => void;
  observeTransport?: (
    stage: "transport-send" | "transport-response" | "transport-error",
  ) => void;
  /** Called by an API adapter around each request, the feedback retry apart from the first; may hold it back or send it again. */
  runRequest?: <Output>(send: () => Promise<Output>) => Promise<Output>;
}

/** One attempt as the model returned it: the raw text and the value parsed from it, when any. */
export interface ScreenedAttempt {
  readonly raw: string;
  readonly parsed: unknown;
}

/** Schema-valid output or a throw; provider-specific features stay on each adapter. */
export interface Generator {
  generate<S extends z.ZodType>(req: GenerateRequest<S>): Promise<z.infer<S>>;
  origin(effort: Effort): Generation;
}
