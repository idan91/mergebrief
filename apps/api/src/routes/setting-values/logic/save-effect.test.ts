import { describe, expect, it } from "vitest";
import { chooseStaleCheckRevision, toAuditDraftDebounce } from "./save-effect";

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
