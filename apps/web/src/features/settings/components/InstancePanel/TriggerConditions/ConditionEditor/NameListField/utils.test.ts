import { MAX_LISTED_NAMES } from "generators/trigger-conditions";
import { describe, expect, it } from "vitest";

import { addName, removeName } from "./utils";

describe("addName", () => {
  it("adds a trimmed name at the end", () => {
    expect(addName(["main"], "  release ")).toEqual({
      ok: true,
      names: ["main", "release"],
    });
  });

  it("changes nothing for a blank name", () => {
    const names = ["main"];

    expect(addName(names, "   ")).toEqual({ ok: true, names });
  });

  it("refuses a name already listed", () => {
    expect(addName(["main"], "main ")).toEqual({
      ok: false,
      refusal: {
        key: "instance.triggerConditions.token.listed",
        values: { name: "main" },
      },
    });
  });

  it("refuses a name once the list is full", () => {
    const full = Array.from(
      { length: MAX_LISTED_NAMES },
      (_, index) => `b${index}`,
    );

    expect(addName(full, "one-more")).toMatchObject({
      ok: false,
      refusal: { key: "instance.triggerConditions.token.full" },
    });
  });
});

describe("removeName", () => {
  it("takes one name out and keeps the order", () => {
    expect(removeName(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });
});
