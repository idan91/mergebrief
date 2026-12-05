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
const line = readDeclarations(rules, ".line");
const lineRules = rules.filter((rule) => rule.selectors.includes(".line"));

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

  it("draws a line as tall as a diff row", () => {
    expect(line.get("block-size")).toBe("var(--diff-line-box)");
  });

  it("starts a line past the diff's number columns at every width", () => {
    expect(line.get("padding-inline-start")).toBe(
      "calc(var(--diff-unified-number-w) + 2 * var(--space-4-5))",
    );
    expect(lineRules).toHaveLength(1);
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
