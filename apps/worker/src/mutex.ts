import { once } from "node:events";

export interface Mutex {
  /** Resolves in call order once every earlier holder released; rejects with the signal's reason on an abort. */
  lock(signal: AbortSignal): Promise<() => void>;
}

/** Settles as `work` does, or rejects with the signal's reason as soon as it aborts; `work` itself is not stopped. */
export async function raceAbort<Value>(
  work: Promise<Value>,
  signal: AbortSignal,
): Promise<Value> {
  const settled = new AbortController();
  const aborted = signal.aborted
    ? Promise.resolve()
    : once(signal, "abort", { signal: settled.signal });
  const rejected = aborted.then((): never => {
    throw signal.reason;
  });
  try {
    return await Promise.race([rejected, work]);
  } finally {
    settled.abort();
  }
}

export function createMutex(): Mutex {
  let lastRelease: Promise<void> = Promise.resolve();
  return {
    async lock(signal) {
      signal.throwIfAborted();
      const earlierRelease = lastRelease;
      const held = Promise.withResolvers<void>();
      lastRelease = earlierRelease.then(() => held.promise);
      try {
        await raceAbort(earlierRelease, signal);
      } catch (error) {
        held.resolve();
        throw error;
      }
      return held.resolve;
    },
  };
}
