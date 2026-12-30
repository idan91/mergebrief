/**
 * What reading ahead may cost, whichever tickets ask: three requests in
 * flight, forty-five in any minute, and none while Notion asked to be left alone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReadAheadBudget } from "../../../../src/context/trackers/notion/read-ahead-budget";
import type { ReadResult } from "../../../../src/context/trackers/read-failure";
import { TicketUnreadReasons } from "../../../../src/types";

const MOST_IN_FLIGHT = 3;
const MOST_PER_MINUTE = 45;
const MINUTE_MS = 60_000;

function makeRefusal(retryAfterMs?: number): ReadResult<never> {
  const error = { reason: TicketUnreadReasons.RATE_LIMITED, detail: "429" };
  return {
    ok: false,
    error: retryAfterMs === undefined ? error : { ...error, retryAfterMs },
  };
}

function countStarts(budget: ReadAheadBudget, attempts: number): number {
  let started = 0;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (budget.tryStart()) {
      started += 1;
      budget.finish();
    }
  }
  return started;
}

describe("ReadAheadBudget", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("holds three places, each free again once its read is over", () => {
    const budget = new ReadAheadBudget();
    const starts = Array.from({ length: MOST_IN_FLIGHT + 1 }, () =>
      budget.tryStart(),
    );
    expect(starts).toEqual([true, true, true, false]);
    budget.finish();
    expect(budget.tryStart()).toBe(true);
  });

  it("starts forty-five reads in a minute and goes on in the next", () => {
    const budget = new ReadAheadBudget();
    expect(countStarts(budget, 200)).toBe(MOST_PER_MINUTE);
    vi.advanceTimersByTime(MINUTE_MS - 1);
    expect(countStarts(budget, 1)).toBe(0);
    vi.advanceTimersByTime(1);
    expect(countStarts(budget, 1)).toBe(1);
  });

  it.each([
    ["the wait Notion named", 4_000, 4_000],
    ["a minute when it named none", undefined, MINUTE_MS],
  ])("rests for %s", (_case, retryAfterMs, restMs) => {
    const budget = new ReadAheadBudget();
    budget.pauseAfter(makeRefusal(retryAfterMs));
    vi.advanceTimersByTime(restMs - 1);
    expect(budget.tryStart()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(budget.tryStart()).toBe(true);
  });

  it("does not rest after any other failure", () => {
    const budget = new ReadAheadBudget();
    budget.pauseAfter({
      ok: false,
      error: { reason: TicketUnreadReasons.TIMEOUT, detail: "reset" },
    });
    expect(budget.tryStart()).toBe(true);
  });
});
