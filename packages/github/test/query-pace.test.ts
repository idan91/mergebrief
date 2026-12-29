// Holds the pace against the queue it replaces: octokit's write queue starts
// one call a second, in the order they arrive.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_QUERIES_PER_WINDOW,
  slowQueries,
  waitForQueryTurn,
} from "../src/auth/query-pace";

const OCTOKIT_SPACING_MS = 1_000;
const MINUTE_MS = 60_000;
const ARRIVALS = 400;
const LONGEST_RUN_MS = ARRIVALS * OCTOKIT_SPACING_MS + 60 * MINUTE_MS;

/** A linear congruential generator, so a failing seed can be run again. */
function makeRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

/** Bursts at one instant, short pauses and quiet stretches, in order. */
function makeArrivals(random: () => number): number[] {
  let at = 0;
  return Array.from({ length: ARRIVALS }, () => {
    const shape = random();
    if (shape > 0.98) {
      at += Math.floor(random() * 2 * MINUTE_MS);
    } else if (shape > 0.7) {
      at += Math.floor(random() * 2 * OCTOKIT_SPACING_MS);
    }
    return at;
  });
}

function listOctokitTurns(arrivals: readonly number[]): number[] {
  let last = -Infinity;
  return arrivals.map((at) => {
    last = Math.max(at, last + OCTOKIT_SPACING_MS);
    return last;
  });
}

async function recordTurns(
  key: string,
  arrivals: readonly number[],
): Promise<number[]> {
  const start = performance.now();
  const turns: number[] = [];
  async function recordTurn(index: number) {
    const turn = await waitForQueryTurn(key);
    turn.hasLeft = true;
    turns[index] = performance.now() - start;
  }

  arrivals.forEach((at, index) => {
    setTimeout(() => {
      void recordTurn(index);
    }, at);
  });
  await vi.advanceTimersByTimeAsync(LONGEST_RUN_MS);
  return turns;
}

function countMostInOneMinute(turns: readonly number[]): number {
  const counts = turns.map(
    (from) =>
      turns.filter((turn) => turn >= from && turn < from + MINUTE_MS).length,
  );
  return Math.max(...counts);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("waitForQueryTurn", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    "sends none later than octokit's queue, nor more a minute, seed %i",
    async (seed) => {
      const random = makeRandom(seed);
      const arrivals = makeArrivals(random);
      const key = `random-${seed}`;
      if (seed % 2 === 0) {
        slowQueries(key, Math.floor(random() * 100));
      }

      const turns = await recordTurns(key, arrivals);

      const octokitTurns = listOctokitTurns(arrivals);
      const late = turns.filter((turn, index) => {
        const allowed = octokitTurns[index] ?? -Infinity;
        return turn > allowed;
      });
      expect(turns).toHaveLength(ARRIVALS);
      expect(late).toEqual([]);
      expect(countMostInOneMinute(octokitTurns)).toBe(MAX_QUERIES_PER_WINDOW);
      expect(countMostInOneMinute(turns)).toBe(MAX_QUERIES_PER_WINDOW);
    },
  );

  it.each([1, 2, 3, 4])(
    "slows the turns already given out once a limit answer comes, seed %i",
    async (seed) => {
      const limitedAt = 90 * OCTOKIT_SPACING_MS;
      const waitSeconds = 30;
      const slowUntil = limitedAt + waitSeconds * 1_000 + MINUTE_MS;
      const arrivals = makeArrivals(makeRandom(seed));
      const key = `limited-${seed}`;
      setTimeout(() => {
        slowQueries(key, waitSeconds);
      }, limitedAt);

      const turns = await recordTurns(key, arrivals);

      const octokitTurns = listOctokitTurns(arrivals);
      const late = turns.filter(
        (turn, index) => turn > (octokitTurns[index] ?? -Infinity),
      );
      const slowTurns = turns.filter(
        (turn) => turn > limitedAt && turn < slowUntil,
      );
      const tooClose = slowTurns.filter(
        (turn, index) =>
          index > 0 && turn - slowTurns[index - 1]! < OCTOKIT_SPACING_MS,
      );
      expect(slowTurns.length).toBeGreaterThan(1);
      expect(tooClose).toEqual([]);
      expect(late).toEqual([]);
      expect(countMostInOneMinute(turns)).toBeLessThanOrEqual(
        MAX_QUERIES_PER_WINDOW,
      );
    },
  );
});
