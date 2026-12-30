import { DEFAULT_HEAD_POLL_INTERVAL_MS } from "../consts";
import type { RunStart } from "../types";

/**
 * Reports the run alive until it claims, so a wait on GitHub is not taken for
 * a dead worker. The claim's lease speaks for it from there. Returns the stop.
 */
export function startUnclaimedRunHeartbeat(start: RunStart): () => void {
  const { deps, projection, target, run, log } = start;

  async function reportAlive(): Promise<void> {
    try {
      await projection.stampUnclaimedRunSeen(target);
    } catch {
      log.debug(
        "generate: heartbeat before the claim failed, next one retries",
      );
    }
  }

  const timer = setInterval(() => {
    if (run.runId === undefined) {
      void reportAlive();
    }
  }, deps.headPollIntervalMs ?? DEFAULT_HEAD_POLL_INTERVAL_MS);
  return () => {
    clearInterval(timer);
  };
}
