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
const lines = readDeclarations(rules, ".lines");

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

  it("sets a file's lines in the diff's own type, so a column is a character", () => {
    expect(lines.get("font-family")).toBe("var(--font-mono)");
    expect(lines.get("font-size")).toBe("var(--font-size-2)");
    expect(lines.get("line-height")).toBe("var(--line-height-reading)");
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
