import { describe, expect, it } from "vitest";

import { isSameHosts } from "./utils";

describe("isSameHosts", () => {
  it("reads the list as a set", () => {
    expect(
      isSameHosts(["a.example", "b.example"], ["b.example", "a.example"]),
    ).toBe(true);
    expect(isSameHosts(["a.example"], ["a.example", "b.example"])).toBe(false);
  });
});
