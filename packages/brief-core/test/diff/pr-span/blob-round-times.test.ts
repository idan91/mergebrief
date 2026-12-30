import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { READ_AHEAD_UNPROVEN_WAIT_MS } from "../../../src/diff/pr-span/consts";
import {
  createBlobRoundTimes,
  type BlobRoundTimes,
} from "../../../src/diff/pr-span/logic/blob-round-times";

const MANY_ROUNDS = 100;

function runSingleRound(times: BlobRoundTimes, ms: number): void {
  times.startRound();
  times.startSingleRead();
  vi.advanceTimersByTime(ms);
  times.endSingleRead();
  times.closeRound();
}

function runSavedRound(times: BlobRoundTimes): void {
  times.startRound();
  times.countTextUsed();
  times.closeRound();
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createBlobRoundTimes", () => {
  it("allows no wait before an answer saved a round", () => {
    const times = createBlobRoundTimes();

    runSingleRound(times, 300);

    expect(times.getMaxWaitMs(MANY_ROUNDS)).toBe(0);
  });

  it("allows the time saved, less the waits", () => {
    const times = createBlobRoundTimes();

    runSingleRound(times, 900);
    runSingleRound(times, 800);
    runSavedRound(times);
    runSavedRound(times);
    times.countWait(500);

    expect(times.getSingleRoundMs()).toBe(800);
    expect(times.getMaxWaitMs(MANY_ROUNDS)).toBe(1_100);
  });

  it("allows no more than single reads of the rounds left would take", () => {
    const times = createBlobRoundTimes();

    runSingleRound(times, 300);
    runSingleRound(times, 300);
    runSavedRound(times);
    runSavedRound(times);

    expect(times.getMaxWaitMs(1)).toBe(300);
  });

  it("allows little while one round alone shows how long single reads take", () => {
    const times = createBlobRoundTimes();

    runSingleRound(times, 10 * READ_AHEAD_UNPROVEN_WAIT_MS);
    runSavedRound(times);

    expect(times.getMaxWaitMs(MANY_ROUNDS)).toBe(READ_AHEAD_UNPROVEN_WAIT_MS);
  });

  it("learns nothing from a round that mixed texts and single reads", () => {
    const times = createBlobRoundTimes();

    times.startRound();
    times.countTextUsed();
    times.startSingleRead();
    vi.advanceTimersByTime(300);
    times.endSingleRead();
    times.closeRound();

    expect(times.getSingleRoundMs()).toBe(Infinity);
    expect(times.getMaxWaitMs(MANY_ROUNDS)).toBe(0);
  });
});
