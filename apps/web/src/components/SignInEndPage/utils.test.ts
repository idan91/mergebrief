import { SignInOutcomes } from "contract";
import { describe, expect, it } from "vitest";

import { parseSignInEndSearch, parseSignInOutcome } from "./utils";

describe("parseSignInEndSearch", () => {
  it("reads a known outcome", () => {
    expect(
      parseSignInEndSearch({ outcome: SignInOutcomes.GITHUB_UNAVAILABLE }),
    ).toEqual({ outcome: SignInOutcomes.GITHUB_UNAVAILABLE });
  });

  it("reads a missing, unknown or repeated outcome as absent", () => {
    expect(parseSignInEndSearch({})).toEqual({});
    expect(parseSignInEndSearch({ outcome: "signed-in-twice" })).toEqual({});
    expect(parseSignInEndSearch({ outcome: ["signed-in"] })).toEqual({});
  });
});

describe("parseSignInOutcome", () => {
  it("keeps an outcome the contract names", () => {
    expect(parseSignInOutcome(SignInOutcomes.CANCELLED)).toBe(
      SignInOutcomes.CANCELLED,
    );
  });

  it("reads anything else the address can carry as absent", () => {
    expect(parseSignInOutcome("<script>alert(1)</script>")).toBeUndefined();
    expect(parseSignInOutcome("toString")).toBeUndefined();
    expect(parseSignInOutcome(["signed-in"])).toBeUndefined();
    expect(parseSignInOutcome(undefined)).toBeUndefined();
  });
});
