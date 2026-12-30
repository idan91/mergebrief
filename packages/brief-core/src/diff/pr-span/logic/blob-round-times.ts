import { READ_AHEAD_UNPROVEN_WAIT_MS } from "../consts";

/**
 * What the rounds of blob reads took, and so how long the next one may wait
 * for texts requested ahead: only with time earlier answers saved.
 */
export interface BlobRoundTimes {
  /** The fastest round of single reads so far: one slow round must not overstate what an answer saves. */
  getSingleRoundMs(): number;
  /** The longest wait allowed for an answer that covers the next `rounds`; none at zero or less. */
  getMaxWaitMs(rounds: number): number;
  countWait(ms: number): void;
  countTextUsed(): void;
  startSingleRead(): void;
  endSingleRead(): void;
  startRound(): void;
  closeRound(): void;
}

export function createBlobRoundTimes(): BlobRoundTimes {
  let singleRoundMs = Infinity;
  let singleRounds = 0;
  let savedRounds = 0;
  let waitedMs = 0;
  let roundStartedAt = 0;
  let lastReadAt = 0;
  let textsUsed = 0;
  let singleReads = 0;

  /** The time answers saved, less the waits. One round of single reads may be a slow one, so it earns little. */
  function countSpareMs(): number {
    const savedMs = savedRounds === 0 ? 0 : savedRounds * singleRoundMs;
    if (singleRounds > 1) {
      return savedMs - waitedMs;
    }
    return Math.min(savedMs, READ_AHEAD_UNPROVEN_WAIT_MS) - waitedMs;
  }

  return {
    getSingleRoundMs: () => singleRoundMs,
    getMaxWaitMs: (rounds) => Math.min(countSpareMs(), rounds * singleRoundMs),
    countWait(ms) {
      waitedMs += ms;
    },
    countTextUsed() {
      textsUsed += 1;
    },
    startSingleRead() {
      singleReads += 1;
    },
    endSingleRead() {
      lastReadAt = performance.now();
    },
    startRound() {
      roundStartedAt = performance.now();
    },
    closeRound() {
      if (textsUsed === 0 && singleReads > 0) {
        const roundMs = Math.max(lastReadAt - roundStartedAt, 1);
        singleRoundMs = Math.min(singleRoundMs, roundMs);
        singleRounds += 1;
      }
      if (singleReads === 0 && textsUsed > 0) {
        savedRounds += 1;
      }
      textsUsed = 0;
      singleReads = 0;
    },
  };
}
