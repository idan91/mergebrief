import type { ResizeTurn, ResizeTurns, SpareTurnLimits } from "../types";

type GrantTurn = (turn: ResizeTurn | undefined) => void;

/** Waits in `queue` for a turn, in arrival order; undefined once `maxWaitMs` passed or the request ended. */
function joinQueue(
  queue: GrantTurn[],
  maxWaitMs: number,
  signal: AbortSignal,
): Promise<ResizeTurn | undefined> {
  const waiter = Promise.withResolvers<ResizeTurn | undefined>();
  const timer = setTimeout(giveUp, maxWaitMs);
  function settle(turn: ResizeTurn | undefined): void {
    clearTimeout(timer);
    signal.removeEventListener("abort", giveUp);
    waiter.resolve(turn);
  }
  function giveUp(): void {
    const index = queue.indexOf(settle);
    if (index !== -1) {
      queue.splice(index, 1);
    }
    settle(undefined);
  }
  signal.addEventListener("abort", giveUp, { once: true });
  queue.push(settle);
  return waiter.promise;
}

/**
 * At most `limit` resizes run at once; a request past it waits in arrival
 * order for up to `maxWaitMs`, and with `maxWaiting` already waiting it is
 * refused at once, since each waiter holds an open upstream response. A spare
 * turn goes only to a request no other is waiting ahead of, and the ones
 * running never lower how many others are let in.
 */
export function createResizeTurns(
  limit: number,
  maxWaitMs: number,
  maxWaiting: number,
  spare: SpareTurnLimits,
): ResizeTurns {
  let running = 0;
  let runningSpare = 0;
  const waiting: GrantTurn[] = [];
  const waitingSpare: GrantTurn[] = [];

  const hasSpareTurn = () => running < limit && runningSpare < spare.maxRunning;

  function openTurn(isSpare: boolean): ResizeTurn {
    const spareCount = isSpare ? 1 : 0;
    running += 1;
    runningSpare += spareCount;
    let released = false;
    return {
      release() {
        if (released) {
          return;
        }
        released = true;
        running -= 1;
        runningSpare -= spareCount;
        grantNext();
      },
    };
  }

  function grantNext(): void {
    const next = waiting.shift();
    if (next !== undefined) {
      next(openTurn(false));
      return;
    }
    if (hasSpareTurn()) {
      waitingSpare.shift()?.(openTurn(true));
    }
  }

  async function waitForTurn(
    signal: AbortSignal,
  ): Promise<ResizeTurn | undefined> {
    if (signal.aborted) {
      return undefined;
    }
    if (running < limit) {
      return openTurn(false);
    }
    const isFull = waiting.length >= maxWaiting + runningSpare;
    return isFull ? undefined : joinQueue(waiting, maxWaitMs, signal);
  }

  async function waitForSpareTurn(
    signal: AbortSignal,
  ): Promise<ResizeTurn | undefined> {
    if (signal.aborted) {
      return undefined;
    }
    if (hasSpareTurn()) {
      return openTurn(true);
    }
    const isFull = waitingSpare.length >= spare.maxWaiting;
    return isFull
      ? undefined
      : joinQueue(waitingSpare, spare.maxWaitMs, signal);
  }

  return {
    waitForTurn,
    waitForSpareTurn,
    countRunning: () => running,
    countWaiting: () => waiting.length,
  };
}
