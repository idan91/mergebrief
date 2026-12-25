import { Providers, type Provider } from "types/generator-config";
import type { HarnessRunResult } from "../../harness/run";
import { AttemptSchema } from "../schemas";
import {
  ExplanationDispatches,
  ExplanationFailureReasons,
  type ExplanationAttempt,
  type ExplanationAttemptResult,
  type ExplanationUsage,
} from "../types";
import { failAttempt } from "../utils";
import {
  ClaudeResultSchema,
  CursorResultSchema,
  CursorInitSchema,
  CodexEventSchema,
  CodexTurnSchema,
} from "./schemas";

export function evaluateSubscriptionRun(
  run: HarnessRunResult,
  provider: Provider,
  request: ExplanationAttempt,
  isOutputSafe: (text: string) => boolean,
): ExplanationAttemptResult {
  if (run.timedOut) {
    return failAttempt(
      ExplanationFailureReasons.TIMEOUT,
      ExplanationDispatches.UNCERTAIN,
    );
  }
  if (run.exitCode !== 0) {
    return failAttempt(
      ExplanationFailureReasons.TRANSPORT,
      ExplanationDispatches.UNCERTAIN,
    );
  }
  let result: ExplanationAttemptResult;
  try {
    result = readSubscriptionAnswer(run.stdout, provider);
  } catch {
    return failInvalidResponse();
  }
  if (!result.ok) {
    return result;
  }
  const { text, usage } = result.value;
  // The input size was an estimate, so a run that finished past it is still a good one.
  // Codex and Cursor take no output limit, so there is none to hold them to.
  const exceeded =
    provider === Providers.CLAUDE_CODE &&
    usage &&
    usage.outputTokens > request.maxOutputTokens;
  if (exceeded) {
    return failAttempt(
      ExplanationFailureReasons.LIMIT_EXCEEDED,
      ExplanationDispatches.TERMINAL,
      usage,
    );
  }
  try {
    if (Object.is(isOutputSafe(text), true)) {
      return result;
    }
  } catch {
    // The guard's exception may contain the answer.
  }
  return failAttempt(
    ExplanationFailureReasons.OUTPUT_SECRET,
    ExplanationDispatches.TERMINAL,
    usage,
  );
}

function failInvalidResponse(): ExplanationAttemptResult {
  return failAttempt(
    ExplanationFailureReasons.INVALID_RESPONSE,
    ExplanationDispatches.UNCERTAIN,
  );
}

function readSubscriptionAnswer(
  stdout: string,
  provider: Provider,
): ExplanationAttemptResult {
  const lines = stdout.trimEnd().split("\n");
  const envelope: unknown = JSON.parse(lines.pop() ?? "");
  if (provider === Providers.CODEX) {
    return readCodexAnswer(lines, envelope);
  }

  if (provider === Providers.CURSOR) {
    const init: unknown = JSON.parse(lines[0] ?? "null");
    if (!CursorInitSchema.safeParse(init).success) {
      return failInvalidResponse();
    }
    const result = CursorResultSchema.safeParse(envelope);
    if (!result.success) {
      return failInvalidResponse();
    }
    const { result: text, usage } = result.data;
    return { ok: true, value: usage ? { text, usage } : { text } };
  }
  const result = ClaudeResultSchema.safeParse(envelope);
  if (!result.success) {
    return failInvalidResponse();
  }
  const { result: text } = result.data;
  const usage = result.data.usage ?? undefined;
  const stop = result.data.stop_reason ?? "end_turn";
  if (stop !== "end_turn") {
    const reason =
      stop === "max_tokens"
        ? ExplanationFailureReasons.LIMIT_EXCEEDED
        : ExplanationFailureReasons.INVALID_RESPONSE;
    return failAttempt(reason, ExplanationDispatches.TERMINAL, usage);
  }
  return { ok: true, value: usage ? { text, usage } : { text } };
}

function readCodexAnswer(
  lines: string[],
  envelope: unknown,
): ExplanationAttemptResult {
  const turn = CodexTurnSchema.safeParse(envelope);
  if (!turn.success) {
    return failInvalidResponse();
  }

  let answer: unknown;
  for (const line of lines) {
    if (!line.trim()) {
      continue;
    }
    const event: unknown = JSON.parse(line);
    const parsed = CodexEventSchema.safeParse(event);
    if (!parsed.success) {
      return failInvalidResponse();
    }
    const { type, item } = parsed.data;
    const failed =
      type === "turn.failed" || type === "error" || type === "turn.completed";
    if (failed) {
      return failInvalidResponse();
    }
    const message = type === "item.completed" && item?.type === "agent_message";
    if (message) {
      answer = item.text;
    }
  }

  const counts = turn.data.usage;
  const usage: ExplanationUsage | undefined = counts
    ? { inputTokens: counts.input_tokens, outputTokens: counts.output_tokens }
    : undefined;
  if (usage && counts?.reasoning_output_tokens !== undefined) {
    usage.reasoningTokens = counts.reasoning_output_tokens;
  }
  const parsed = AttemptSchema.shape.packet.safeParse(answer);
  if (!parsed.success) {
    return failAttempt(
      ExplanationFailureReasons.INVALID_RESPONSE,
      ExplanationDispatches.TERMINAL,
      usage,
    );
  }
  const text = parsed.data;
  return { ok: true, value: usage ? { text, usage } : { text } };
}
