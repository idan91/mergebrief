// How many GitHub calls the walks of this process may have in flight. GitHub
// limits what one server does as well as what one person does and says little
// about where, so a walk goes wider than three only while a reader waits for
// all of it, while few others do the same, and while GitHub has not objected.
import type { ListingBudget } from "github";

/** What every walk may hold however many run, and all it holds unwatched. */
export const NARROW_WALK_CALLS = 3;
/** The most calls octokit lets one token have in flight. */
export const WIDE_WALK_CALLS = 10;
/** Past this many in the process, every walk is back to its three. */
export const PROCESS_WALK_CALLS = 30;
/** After GitHub answered with a rate limit; its longest window is an hour. */
export const NARROW_AFTER_LIMIT_MS = 60 * 60 * 1000;

/** The calls of one walk, or of one listing taken ahead of it. */
export interface WalkLane extends ListingBudget {
  /** Waits for a free call, in the order asked. */
  run<Outcome>(call: () => Promise<Outcome>): Promise<Outcome>;
  /** A reader now waits for all of it. */
  widen(): void;
}

export interface WalkBudget {
  openLane(): WalkLane;
}

export function createWalkBudget(): WalkBudget {
  let processCalls = 0;
  let narrowUntil = 0;

  function openLane(): WalkLane {
    const waiting: Array<() => void> = [];
    let calls = 0;
    let isWide = false;

    /** Calls past the ones in flight, before the three every walk may hold. */
    function countSpare(): number {
      if (!isWide || Date.now() < narrowUntil) {
        return 0;
      }
      const spare = Math.min(
        WIDE_WALK_CALLS - calls,
        PROCESS_WALK_CALLS - processCalls,
      );
      return Math.max(0, spare);
    }

    function hold(count: number): void {
      calls += count;
      processCalls += count;
    }

    function startWaiting(): void {
      while (calls < NARROW_WALK_CALLS || countSpare() > 0) {
        const start = waiting.shift();
        if (start === undefined) {
          return;
        }
        hold(1);
        start();
      }
    }

    function release(count: number): void {
      hold(-count);
      startWaiting();
    }

    return {
      async run(call) {
        const slot = Promise.withResolvers<void>();
        waiting.push(slot.resolve);
        startWaiting();
        await slot.promise;
        try {
          return await call();
        } finally {
          release(1);
        }
      },
      widen() {
        isWide = true;
        startWaiting();
      },
      borrow(wanted) {
        const borrowed = Math.max(0, Math.min(wanted, countSpare()));
        hold(borrowed);
        return borrowed;
      },
      giveBack: release,
      reportRateLimit() {
        narrowUntil = Date.now() + NARROW_AFTER_LIMIT_MS;
      },
    };
  }

  return { openLane };
}
