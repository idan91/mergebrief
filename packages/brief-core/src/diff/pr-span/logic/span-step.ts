import type { Result } from "types/utils";
import { PrSpanFailureKinds, type PrSpanFailure } from "../types";
import { SpanRunnerError } from "./line-diff";

/**
 * The runner step's answer. A `SpanRunnerError` is infrastructure, so the
 * span reads transient; an aborted read throws the signal's reason, and any
 * other throw is a bug that propagates.
 */
export async function runSpanStep<Answer>(
  step: Promise<Answer>,
  signal: AbortSignal,
): Promise<Result<Answer, PrSpanFailure>> {
  try {
    return { ok: true, value: await step };
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof SpanRunnerError)) {
      throw error;
    }
    return { ok: false, error: { kind: PrSpanFailureKinds.TRANSIENT } };
  }
}
