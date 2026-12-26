// Holds the pace against the queue it replaces: octokit's write queue starts
// one call a second, in the order they arrive.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_QUERIES_PER_WINDOW,
  MAX_SHARED_QUERIES_PER_WINDOW,
  recordAnswerTime,
  SLOW_QUERY_SPACING_MS,
  slowQueries,
  waitForQueryTurn,
} from "../src/auth/query-pace";

const OCTOKIT_SPACING_MS = 1_000;
const MINUTE_MS = 60_000;
const ARRIVALS = 400;
const KEYS_PER_SHARED = 5;
/** Long enough to bring the shared limit down to one key's share, and past it. */
const LONGEST_ANSWER_MS = 1_200;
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

function makeBurst(size: number): number[] {
  return Array.from({ length: size }, () => 0);
}

function listOctokitTurns(arrivals: readonly number[]): number[] {
  let last = -Infinity;
  return arrivals.map((at) => {
    last = Math.max(at, last + OCTOKIT_SPACING_MS);
    return last;
  });
}

async function recordTurns(
  arrivals: readonly number[],
  waitForTurn: (index: number) => Promise<void>,
): Promise<number[]> {
  const start = performance.now();
  const turns: number[] = [];
  async function recordTurn(index: number) {
    await waitForTurn(index);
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

/** One query of a key of its own, which GitHub took `answerMs` over. */
async function answerOne(sharedKey: string, answerMs: number): Promise<void> {
  await waitForQueryTurn(`${sharedKey}-first`, sharedKey);
  recordAnswerTime(sharedKey, answerMs);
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

      const turns = await recordTurns(arrivals, () => waitForQueryTurn(key));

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

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    "sends keys under one shared key no later than one queue would, seed %i",
    async (seed) => {
      const random = makeRandom(seed);
      const arrivals = makeArrivals(random);
      const owners = arrivals.map(() => Math.floor(random() * KEYS_PER_SHARED));
      const sharedKey = `shared-${seed}`;
      const queueKey = `queue-${seed}`;
      const slowedAt = arrivals[ARRIVALS / 2] ?? 0;
      const slowFor = Math.floor(random() * 100);
      setTimeout(() => {
        slowQueries(sharedKey, slowFor);
        slowQueries(queueKey, slowFor);
      }, slowedAt);

      const longestAnswerMs = random() * LONGEST_ANSWER_MS;
      const [turns, queueTurns] = await Promise.all([
        recordTurns(arrivals, (index) => {
          recordAnswerTime(sharedKey, random() * longestAnswerMs);
          return waitForQueryTurn(`${sharedKey}-${owners[index]}`, sharedKey);
        }),
        recordTurns(arrivals, () => waitForQueryTurn(queueKey)),
      ]);

      const late = turns.filter(
        (turn, index) => turn > (queueTurns[index] ?? -Infinity),
      );
      const mostPerKey = Array.from({ length: KEYS_PER_SHARED }, (_, owner) => {
        const ownTurns = turns.filter(
          (_turn, index) => owners[index] === owner,
        );
        return countMostInOneMinute(ownTurns);
      });
      const slowEnd = slowedAt + slowFor * 1_000 + MINUTE_MS;
      const slowTurns = turns.filter((_turn, index) => {
        const arrivedAt = arrivals[index] ?? 0;
        return arrivedAt > slowedAt && arrivedAt < slowEnd;
      });
      const tooClose = slowTurns.filter((turn, index) => {
        const previous = slowTurns[index - 1] ?? -Infinity;
        return turn - previous < SLOW_QUERY_SPACING_MS;
      });
      expect(turns).toHaveLength(ARRIVALS);
      expect(late).toEqual([]);
      expect(Math.max(...mostPerKey)).toBeLessThanOrEqual(
        MAX_QUERIES_PER_WINDOW,
      );
      expect(countMostInOneMinute(turns)).toBeLessThanOrEqual(
        MAX_SHARED_QUERIES_PER_WINDOW,
      );
      expect(slowTurns.length).toBeGreaterThan(1);
      expect(tooClose).toEqual([]);
    },
  );

  it("holds a key to its own minute while the shared key is slow", async () => {
    const arrivals = makeBurst(MAX_QUERIES_PER_WINDOW + 1);
    const lastIndex = MAX_QUERIES_PER_WINDOW;

    const turns = await recordTurns(arrivals, (index) => {
      if (index === lastIndex) {
        slowQueries("shared-full", 0);
      }
      return waitForQueryTurn("full", "shared-full");
    });

    expect(turns[lastIndex - 1]).toBe(0);
    expect(turns[lastIndex]).toBe(MINUTE_MS);
  });

  it("gives every key its own minute again once the shared key recovers", async () => {
    slowQueries("shared-recovered", 0);
    await waitForQueryTurn("recovered-0", "shared-recovered");
    await vi.advanceTimersByTimeAsync(MINUTE_MS);
    await answerOne("shared-recovered", 1);
    const arrivals = makeBurst(2 * MAX_QUERIES_PER_WINDOW);

    const turns = await recordTurns(arrivals, (index) =>
      waitForQueryTurn(`recovered-${index % 2}`, "shared-recovered"),
    );

    expect(turns).toEqual(arrivals);
  });

  it.each([
    ["GitHub has not answered yet", undefined, MAX_QUERIES_PER_WINDOW],
    ["answers take a second", 1_000, MAX_QUERIES_PER_WINDOW],
    ["answers take two seconds", 2_000, MAX_QUERIES_PER_WINDOW],
    ["answers take 400 ms", 400, MINUTE_MS / 400],
    ["answers take 10 ms", 10, 200],
  ])("caps all keys together when %s", async (title, answerMs, cap) => {
    await waitForQueryTurn(`${title}-first`, title);
    if (answerMs !== undefined) {
      recordAnswerTime(title, answerMs);
    }
    const arrivals = makeBurst(2 * MAX_SHARED_QUERIES_PER_WINDOW);

    const turns = await recordTurns(arrivals, (index) =>
      waitForQueryTurn(`${title}-${index % 50}`, title),
    );

    expect(turns.filter((turn) => turn === 0)).toHaveLength(cap - 1);
    expect(countMostInOneMinute(turns)).toBe(cap);
  });

  it("lets a key past the waiting queries of a busy one", async () => {
    await answerOne("shared-busy", 1);
    const arrivals = makeBurst(2 * MAX_QUERIES_PER_WINDOW + 1);

    const turns = await recordTurns(arrivals, (index) => {
      const isLast = index === 2 * MAX_QUERIES_PER_WINDOW;
      return waitForQueryTurn(isLast ? "quiet" : "busy", "shared-busy");
    });

    expect(turns.at(-2)).toBe(MINUTE_MS);
    expect(turns.at(-1)).toBe(0);
  });

  it("keeps the shared minute full while a busy key's queries wait", async () => {
    await answerOne("shared-packed", 1);
    const busy = 2 * MAX_QUERIES_PER_WINDOW;
    const arrivals = makeBurst(busy + MAX_SHARED_QUERIES_PER_WINDOW);

    const turns = await recordTurns(arrivals, (index) => {
      const key = index < busy ? "busy-one" : `other-${index % 10}`;
      return waitForQueryTurn(key, "shared-packed");
    });

    expect(Math.max(...turns)).toBe(MINUTE_MS);
  });

  it("forgets answer times with the keys that went quiet", async () => {
    await answerOne("shared-quiet", 1);
    await vi.advanceTimersByTimeAsync(MINUTE_MS);
    const arrivals = makeBurst(MAX_QUERIES_PER_WINDOW + 1);

    const turns = await recordTurns(arrivals, (index) =>
      waitForQueryTurn(`quiet-again-${index % 2}`, "shared-quiet"),
    );

    expect(turns.at(-1)).toBe(MINUTE_MS);
  });
});
