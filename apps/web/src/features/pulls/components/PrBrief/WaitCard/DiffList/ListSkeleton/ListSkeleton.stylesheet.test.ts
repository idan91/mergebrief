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
  it("names itself the list a split row reads the width of", () => {
    expect(readDeclarations(rules, ".skeleton").get("container")).toBe(
      "skeleton-diff-list/inline-size",
    );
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
