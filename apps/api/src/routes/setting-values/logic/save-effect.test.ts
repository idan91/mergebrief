import { SaveEffects, DailyCaps } from "types/instance-settings";
import { describe, expect, it } from "vitest";
import {
  chooseStaleCheckRevision,
  decideDailyCapEffect,
  toAuditDraftDebounce,
} from "./save-effect";

describe("decideDailyCapEffect", () => {
  it("calls a raise or a lift loosening", () => {
    expect(decideDailyCapEffect(10, 11)).toBe(SaveEffects.LOOSENING);
    expect(decideDailyCapEffect(10, DailyCaps.UNLIMITED)).toBe(
      SaveEffects.LOOSENING,
    );
  });

  it("calls a lower or a cap on an unlimited instance tightening", () => {
    expect(decideDailyCapEffect(10, 9)).toBe(SaveEffects.TIGHTENING);
    expect(decideDailyCapEffect(DailyCaps.UNLIMITED, 1_000_000)).toBe(
      SaveEffects.TIGHTENING,
    );
  });

  it("calls an unchanged cap neither", () => {
    expect(decideDailyCapEffect(10, 10)).toBe(SaveEffects.NEITHER);
    expect(decideDailyCapEffect(DailyCaps.UNLIMITED, DailyCaps.UNLIMITED)).toBe(
      SaveEffects.NEITHER,
    );
  });
});

describe("chooseStaleCheckRevision", () => {
  it("keeps the page's revision when it is not later than the reading", () => {
    expect(chooseStaleCheckRevision(3n, 5n)).toBe(3n);
    expect(chooseStaleCheckRevision(5n, 5n)).toBe(5n);
  });

  it("clamps a revision from the future to the reading's", () => {
    expect(chooseStaleCheckRevision(99n, 5n)).toBe(5n);
  });
});

describe("toAuditDraftDebounce", () => {
  it("writes seconds as a number and no wait as off", () => {
    expect(toAuditDraftDebounce(90)).toBe(90);
    expect(toAuditDraftDebounce(null)).toBe("off");
  });
});
