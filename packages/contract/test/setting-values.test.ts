import { DailyCaps, SaveEffects } from "types/instance-settings";
import { describe, expect, it } from "vitest";
import { decideDailyCapEffect } from "../src/index";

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
