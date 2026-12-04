import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const file = fileURLToPath(
  new URL("./ListSkeleton.module.scss", import.meta.url),
);
const rules = parseCompiledRules(compileStylesheet(file));

describe("ListSkeleton stylesheet", () => {
  it("holds the toolbar's line with no box ahead of the count", () => {
    const facts = readDeclarations(rules, ".facts");
    const strut = readDeclarations(rules, ".facts::before");

    expect(facts.get("min-block-size")).toBe("1lh");
    expect(strut.size).toBe(0);
  });

  it("draws a file's head as tall as a file row", () => {
    expect(readDeclarations(rules, ".row").get("block-size")).toBe(
      "var(--wait-file-row-h)",
    );
  });

  it("names itself the list a split row reads the width of", () => {
    expect(readDeclarations(rules, ".skeleton").get("container")).toBe(
      "skeleton-diff-list/inline-size",
    );
  });

  it("leaves the diff's type to the rows that measure in it", () => {
    const lines = readDeclarations(rules, ".lines");

    expect(lines.has("font-family")).toBe(false);
    expect(lines.has("font-size")).toBe(false);
  });

  it("clears its own fills and edges where the shine draws it again", () => {
    const fills = readDeclarations(
      rules,
      "[data-layer=shine] .list, [data-layer=shine] .lines",
    );
    const edges = readDeclarations(
      rules,
      "[data-layer=shine] .list, [data-layer=shine] .row, [data-layer=shine] .file + .file",
    );

    expect(fills.get("background")).toBe("none");
    expect(edges.get("border-color")).toBe("transparent");
  });
});
