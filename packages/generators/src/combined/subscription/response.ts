import { Providers, type Provider } from "types/generator-config";
import type { HarnessRunResult } from "../../harness/run";
import { AttemptSchema } from "../schemas";
import {
  CombinedDispatches,
  CombinedFailureReasons,
  type CombinedAttempt,
  type CombinedAttemptResult,
  type CombinedUsage,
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
  request: CombinedAttempt,
  isOutputSafe: (text: string) => boolean,
): CombinedAttemptResult {
  if (run.timedOut) {
    return failAttempt(
      CombinedFailureReasons.TIMEOUT,
      CombinedDispatches.UNCERTAIN,
    );
  }
  if (run.exitCode !== 0) {
    return failAttempt(
      CombinedFailureReasons.TRANSPORT,
      CombinedDispatches.UNCERTAIN,
    );
  }
  let result: CombinedAttemptResult;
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
  const exceeded = usage && usage.outputTokens > request.maxOutputTokens;
  if (exceeded) {
    return failAttempt(
      CombinedFailureReasons.LIMIT_EXCEEDED,
      CombinedDispatches.TERMINAL,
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
    CombinedFailureReasons.OUTPUT_SECRET,
    CombinedDispatches.TERMINAL,
    usage,
  );
}

function failInvalidResponse(): CombinedAttemptResult {
  return failAttempt(
    CombinedFailureReasons.INVALID_RESPONSE,
    CombinedDispatches.UNCERTAIN,
  );
}

function readSubscriptionAnswer(
  stdout: string,
  provider: Provider,
): CombinedAttemptResult {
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
        ? CombinedFailureReasons.LIMIT_EXCEEDED
        : CombinedFailureReasons.INVALID_RESPONSE;
    return failAttempt(reason, CombinedDispatches.TERMINAL, usage);
  }
  return { ok: true, value: usage ? { text, usage } : { text } };
}

function readCodexAnswer(
  lines: string[],
  envelope: unknown,
): CombinedAttemptResult {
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
  const usage: CombinedUsage | undefined = counts
    ? { inputTokens: counts.input_tokens, outputTokens: counts.output_tokens }
    : undefined;
  if (usage && counts?.reasoning_output_tokens !== undefined) {
    usage.reasoningTokens = counts.reasoning_output_tokens;
  }
  const parsed = AttemptSchema.shape.packet.safeParse(answer);
  if (!parsed.success) {
    return failAttempt(
      CombinedFailureReasons.INVALID_RESPONSE,
      CombinedDispatches.TERMINAL,
      usage,
    );
  }
  const text = parsed.data;
  return { ok: true, value: usage ? { text, usage } : { text } };
}
