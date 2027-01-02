import { SignInOutcomes } from "contract";
import { describe, expect, it } from "vitest";

import { parseSignInEndSearch } from "./utils";

describe("parseSignInEndSearch", () => {
  it("reads a known outcome", () => {
    expect(
      parseSignInEndSearch({ outcome: SignInOutcomes.GITHUB_UNAVAILABLE }),
    ).toEqual({ outcome: SignInOutcomes.GITHUB_UNAVAILABLE });
  });

  it("reads a missing, unknown or repeated outcome as absent", () => {
    expect(parseSignInEndSearch({})).toEqual({});
    expect(parseSignInEndSearch({ outcome: "signed-in-twice" })).toEqual({});
    expect(parseSignInEndSearch({ outcome: "toString" })).toEqual({});
    expect(parseSignInEndSearch({ outcome: ["signed-in"] })).toEqual({});
  });
});
