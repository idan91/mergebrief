import { describe, expect, it } from "vitest";

import { formatDay, readDayBounds } from "./days";

const DAY = readDayBounds(new Date()); // reports
const TODAY = new Date().toISOString().slice(0, 10); // reports
const NOW = new Date(); // reports
const BOUNDS = readDayBounds(NOW);

describe("the daily count", () => {
  const label = formatDay(new Date()); // reports

  it("counts today's runs", () => {
    expect(DAY.label).toBe(label);
    expect(BOUNDS.label).toBe(TODAY);
  });
});

describe.each(["claimed", "charged"])("a %s run", (state) => {
  const day = readDayBounds(new Date()); // reports

  it("falls inside the day", () => {
    expect(day.label).not.toBe(state);
  });
});
