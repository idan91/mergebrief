import { describe, expect, it } from "vitest";
import {
  chooseStaleCheckRevision,
  toAuditDraftDebounce,
  toAuditKnob,
} from "./save-effect";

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

describe("toAuditKnob", () => {
  it("writes a number or a word as it is", () => {
    expect(toAuditKnob(8)).toBe(8);
    expect(toAuditKnob("on-model-swap")).toBe("on-model-swap");
  });

  it("writes a switch as on or off", () => {
    expect(toAuditKnob(true)).toBe("on");
    expect(toAuditKnob(false)).toBe("off");
  });

  it("writes not set as default", () => {
    expect(toAuditKnob(null)).toBe("default");
    expect(toAuditKnob(undefined)).toBe("default");
  });
});
