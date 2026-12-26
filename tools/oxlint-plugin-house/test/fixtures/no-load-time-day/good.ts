import { describe, expect, it, vi } from "vitest";

import { makeDayAroundNow, readDayBounds } from "./days";

const LEAP_DAY = readDayBounds(new Date("2028-02-29T12:00:00Z"));
const DAY = makeDayAroundNow();

function readToday(): string {
  return readDayBounds(new Date()).label;
}

describe("the daily count", () => {
  it("names the day of a fixed clock", () => {
    vi.useFakeTimers({ now: new Date("2028-02-29T12:00:00Z") });

    expect(readToday()).toBe(LEAP_DAY.label);
    expect(readDayBounds(new Date()).label).not.toBe(DAY.label);
  });
});
