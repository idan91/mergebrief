import { DailyCaps, SaveEffects } from "types/instance-settings";
import { describe, expect, it } from "vitest";
import {
  ATTACHMENT_MAX_BYTES,
  AttachmentLimitBounds,
  decideDailyCapEffect,
  decideRetentionEffect,
} from "../src/index";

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

describe("decideRetentionEffect", () => {
  it("calls a shorter window, or a number after forever, loosening", () => {
    expect(decideRetentionEffect(90, 30)).toBe(SaveEffects.LOOSENING);
    expect(decideRetentionEffect(null, 365)).toBe(SaveEffects.LOOSENING);
  });

  it("calls a longer window, or forever after a number, tightening", () => {
    expect(decideRetentionEffect(30, 90)).toBe(SaveEffects.TIGHTENING);
    expect(decideRetentionEffect(365, null)).toBe(SaveEffects.TIGHTENING);
  });

  it("calls an unchanged window neither", () => {
    expect(decideRetentionEffect(30, 30)).toBe(SaveEffects.NEITHER);
    expect(decideRetentionEffect(null, null)).toBe(SaveEffects.NEITHER);
  });
});

describe("AttachmentLimitBounds", () => {
  it("holds a window's megabytes to at least one file's", () => {
    const megabyte = 1024 * 1024;

    expect(
      AttachmentLimitBounds.MIN_QUOTA_MB * megabyte,
    ).toBeGreaterThanOrEqual(ATTACHMENT_MAX_BYTES);
    expect(AttachmentLimitBounds.MIN_QUOTA_MB).toBe(10);
  });
});
