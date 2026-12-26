import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createWalkBudget,
  NARROW_AFTER_LIMIT_MS,
  NARROW_WALK_CALLS,
  PROCESS_WALK_CALLS,
  WIDE_WALK_CALLS,
  type WalkBudget,
  type WalkLane,
} from "./walk-budget";

const CALLS_PER_WALK = 40;
const WIDE_WALKS_AT_ONCE = PROCESS_WALK_CALLS / WIDE_WALK_CALLS;

/** A walk of held calls; `inFlight` and `ended` count what it did. */
function startWalk(lane: WalkLane, calls = CALLS_PER_WALK) {
  const releases: Array<() => void> = [];
  const walk = { inFlight: 0, ended: 0 };
  const whole = Promise.all(
    Array.from({ length: calls }, () =>
      lane.run(async () => {
        walk.inFlight += 1;
        await new Promise<void>((resolve) => {
          releases.push(resolve);
        });
        walk.inFlight -= 1;
        walk.ended += 1;
      }),
    ),
  );
  return {
    walk,
    whole,
    async answerRound(): Promise<void> {
      for (const release of releases.splice(0)) {
        release();
      }
      await settle();
    },
  };
}

/** Lets every slot that is free be taken. */
async function settle(): Promise<void> {
  const HOPS = 10;
  for (let hop = 0; hop < HOPS; hop += 1) {
    await Promise.resolve();
  }
}

function openWideLane(budget: WalkBudget): WalkLane {
  const lane = budget.openLane();
  lane.widen();
  return lane;
}

function sum(counts: readonly number[]): number {
  return counts.reduce((total, count) => total + count, 0);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the walk budget", () => {
  it("holds a walk nobody waits for to three calls, and widens it at once", async () => {
    const lane = createWalkBudget().openLane();
    const { walk, answerRound } = startWalk(lane);
    await settle();
    const unwatched = walk.inFlight;
    await answerRound();
    const stillUnwatched = walk.inFlight;

    lane.widen();
    await settle();

    expect([unwatched, stillUnwatched]).toEqual([
      NARROW_WALK_CALLS,
      NARROW_WALK_CALLS,
    ]);
    expect(walk.inFlight).toBe(WIDE_WALK_CALLS);
  });

  it("gives a walk its three calls when the process is full, and no more", async () => {
    const budget = createWalkBudget();
    const wide = Array.from({ length: WIDE_WALKS_AT_ONCE }, () =>
      startWalk(openWideLane(budget)),
    );
    const late = startWalk(openWideLane(budget));
    await settle();

    expect(wide.map(({ walk }) => walk.inFlight)).toEqual(
      wide.map(() => WIDE_WALK_CALLS),
    );
    expect(late.walk.inFlight).toBe(NARROW_WALK_CALLS);
  });

  it("brings many walks at once down to three calls each", async () => {
    const WALKS = 20;
    const budget = createWalkBudget();
    const crowd = Array.from({ length: WALKS }, () =>
      startWalk(openWideLane(budget)),
    );
    await settle();
    const arrived = sum(crowd.map(({ walk }) => walk.inFlight));

    for (const { answerRound } of crowd) {
      await answerRound();
    }

    const over = PROCESS_WALK_CALLS - WIDE_WALKS_AT_ONCE * NARROW_WALK_CALLS;
    expect(arrived).toBeLessThanOrEqual(WALKS * NARROW_WALK_CALLS + over);
    expect(crowd.map(({ walk }) => walk.inFlight)).toEqual(
      crowd.map(() => NARROW_WALK_CALLS),
    );
  });

  it("goes back to three calls for an hour after a rate limit", async () => {
    const budget = createWalkBudget();
    const lane = openWideLane(budget);
    const running = startWalk(lane);
    await settle();

    lane.reportRateLimit();
    await running.answerRound();
    const after = running.walk.inFlight;
    const other = startWalk(openWideLane(budget));
    await settle();
    const spared = lane.borrow(1);
    vi.setSystemTime(Date.now() + NARROW_AFTER_LIMIT_MS);
    await running.answerRound();

    expect([after, other.walk.inFlight, spared]).toEqual([
      NARROW_WALK_CALLS,
      NARROW_WALK_CALLS,
      0,
    ]);
    expect(running.walk.inFlight).toBe(WIDE_WALK_CALLS);
  });

  it("lends what is left of a wide walk's calls, and takes it back", async () => {
    const lane = openWideLane(createWalkBudget());
    const { walk } = startWalk(lane, 1);
    await settle();

    const lent = lane.borrow(CALLS_PER_WALK);
    const lentTwice = lane.borrow(1);
    const waiting = startWalk(lane);
    await settle();
    const besideTheLoan = waiting.walk.inFlight;
    lane.giveBack(lent);
    await settle();

    expect(walk.inFlight).toBe(1);
    expect([lent, lentTwice]).toEqual([WIDE_WALK_CALLS - 1, 0]);
    expect(besideTheLoan).toBe(0);
    expect(waiting.walk.inFlight).toBe(WIDE_WALK_CALLS - 1);
  });

  it("lends nothing to a walk nobody waits for", () => {
    expect(createWalkBudget().openLane().borrow(CALLS_PER_WALK)).toBe(0);
  });

  it("never lends past what the process may hold", async () => {
    const budget = createWalkBudget();
    const others = PROCESS_WALK_CALLS - WIDE_WALK_CALLS;
    for (let held = 0; held < others; held += WIDE_WALK_CALLS) {
      openWideLane(budget).borrow(WIDE_WALK_CALLS);
    }
    startWalk(budget.openLane());
    await settle();

    expect(openWideLane(budget).borrow(CALLS_PER_WALK)).toBe(
      WIDE_WALK_CALLS - NARROW_WALK_CALLS,
    );
  });

  it("frees the slot of a call that threw, and starts calls in order", async () => {
    const CALLS = 8;
    const lane = createWalkBudget().openLane();
    const started: number[] = [];

    const outcomes = await Promise.allSettled(
      Array.from({ length: CALLS }, (_, index) =>
        lane.run(async () => {
          started.push(index);
          throw new Error("refused");
        }),
      ),
    );

    expect(started).toEqual(Array.from({ length: CALLS }, (_, at) => at));
    expect(outcomes.every(({ status }) => status === "rejected")).toBe(true);
  });
});
