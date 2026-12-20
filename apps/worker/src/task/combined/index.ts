import type { Task } from "graphile-worker";
import { CombinedJobSchema } from "./schemas";

export type ConsumeCombined = (
  attemptId: bigint,
  signal?: AbortSignal,
) => Promise<void>;

export function createCombinedTask(consume?: ConsumeCombined): Task {
  return async (payload, helpers) => {
    const parsed = CombinedJobSchema.safeParse(payload);
    if (!parsed.success) {
      return;
    }

    // Leave an unhandled job visible to the Operator during a mixed deployment.
    if (!consume) {
      throw new Error("Combined consumer disabled");
    }
    try {
      if (helpers?.abortSignal) {
        await consume(parsed.data.attempt_id, helpers.abortSignal);
      } else {
        await consume(parsed.data.attempt_id);
      }
    } catch {
      // Graphile persists thrown messages on failed jobs.
      throw new Error("Combined consumer failed");
    }
  };
}
