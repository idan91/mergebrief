import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(new URL("./TrackBar.module.scss", import.meta.url));
const rules = parseCompiledRules(compileStylesheet(SHEET));
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const PINNED_TRACK = ".bar[data-stuck] .track";
const MOVING_PARTS = [
  ".bar[data-motion=on] .track",
  ".bar[data-motion=on] .pinnedHead",
  ".bar[data-motion=on][data-stuck] .pinnedHead",
];

describe("TrackBar stylesheet", () => {
  it("fills the row until the bar pins, then narrows for the status head", () => {
    expect(readDeclarations(rules, ".track").get("inline-size")).toBe("100%");
    expect(readDeclarations(rules, PINNED_TRACK).get("inline-size")).toBe(
      "21.25rem",
    );
  });

  it("keeps the status head out of sight and out of the row until then", () => {
    const head = readDeclarations(rules, ".pinnedHead");

    expect(head.get("flex")).toBe("1 1 0");
    expect(head.get("visibility")).toBe("hidden");
    expect(
      readDeclarations(rules, ".bar[data-stuck] .pinnedHead").get("visibility"),
    ).toBe("visible");
  });

  it("moves nothing for a reader who asked for less motion", () => {
    const still = rules.filter(
      (rule) =>
        rule.media === REDUCED_MOTION &&
        rule.declarations.get("transition") === "none",
    );

    expect(still.flatMap((rule) => rule.selectors).toSorted()).toEqual(
      MOVING_PARTS.toSorted(),
    );
  });
});
