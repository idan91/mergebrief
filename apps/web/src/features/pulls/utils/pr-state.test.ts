import { describe, expect, it } from "vitest";

import {
  isNoLongerOpen,
  isSupersededForGood,
  type SupersededStopSource,
} from "./pr-state";

describe("isNoLongerOpen", () => {
  it.each(["closed", "merged"] as const)("holds for a %s PR", (prState) => {
    expect(isNoLongerOpen(prState)).toBe(true);
  });

  it.each(["open", "unknown"] as const)("stays false for %s", (prState) => {
    expect(isNoLongerOpen(prState)).toBe(false);
  });
});

describe("isSupersededForGood", () => {
  const OPEN_INSTALLED: SupersededStopSource = {
    state: "open",
    appInstalled: true,
  };

  it("expects a newer push on an open installation PR", () => {
    expect(isSupersededForGood(OPEN_INSTALLED)).toBe(false);
  });

  it.each(["closed", "merged"] as const)(
    "stops a %s installation PR",
    (state) => {
      const meta = { ...OPEN_INSTALLED, state };
      expect(isSupersededForGood(meta)).toBe(true);
    },
  );

  it("never stops a url row, whose worker queues the moved head", () => {
    const meta = {
      ...OPEN_INSTALLED,
      state: "closed",
      appInstalled: false,
    } as const;
    expect(isSupersededForGood(meta)).toBe(false);
  });
});
