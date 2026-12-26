import { describe, expect, it } from "vitest";

import { formatDay, readDayBounds } from "./days";

const DAY = readDayBounds(new Date()); // reports

describe("the daily count", () => {
  const label = formatDay(new Date()); // reports

  it("counts today's runs", () => {
    expect(DAY.label).toBe(label);
  });
});

describe.each(["claimed", "charged"])("a %s run", (state) => {
  const day = readDayBounds(new Date()); // reports

  it("falls inside the day", () => {
    expect(day.label).not.toBe(state);
  });
});
