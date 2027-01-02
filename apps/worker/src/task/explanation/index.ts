import type { Task } from "graphile-worker";
import { ExplanationJobSchema } from "./schemas";

export type ConsumeExplanation = (
  attemptId: bigint,
  signal?: AbortSignal,
  /** When the signal aborts at the latest, in epoch milliseconds. */
  deadline?: number,
) => Promise<void>;

export function createExplanationTask(consume: ConsumeExplanation): Task {
  return async (payload, helpers) => {
    const parsed = ExplanationJobSchema.safeParse(payload);
    if (!parsed.success) {
      return;
    }

    try {
      if (helpers?.abortSignal) {
        await consume(parsed.data.attempt_id, helpers.abortSignal);
      } else {
        await consume(parsed.data.attempt_id);
      }
    } catch (error) {
      // Graphile persists the thrown message on the failed job, never its cause; the log line names both.
      throw new Error("Explanation consumer failed", { cause: error });
    }
  };
}
