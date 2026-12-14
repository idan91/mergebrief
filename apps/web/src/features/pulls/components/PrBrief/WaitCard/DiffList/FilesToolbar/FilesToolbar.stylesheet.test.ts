import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readContainerDeclarations,
  readDeclarations,
} from "@web/test/compiled-css";

const file = fileURLToPath(
  new URL("./FilesToolbar.module.scss", import.meta.url),
);
const rules = parseCompiledRules(compileStylesheet(file));

describe("FilesToolbar stylesheet", () => {
  it("holds the loading facts' line in the count's own type", () => {
    const shapes = readDeclarations(rules, ".shapes");
    const count = readDeclarations(rules, ".count");

    expect(shapes.get("min-block-size")).toBe("1lh");
    expect(shapes.get("font-size")).toBe(count.get("font-size"));
  });

  it("gives the loading facts the room the facts take", () => {
    const pending = readDeclarations(rules, ".pendingFacts");
    const facts = readDeclarations(rules, ".facts");

    expect(pending.get("flex")).toBe("1 1 0");
    expect(pending.get("flex")).toBe(facts.get("flex"));
  });

  it("reserves the loaded facts row while a narrow toolbar is loading", () => {
    const shared = readContainerDeclarations(
      rules,
      ".pendingFacts, .facts",
      "(width < 28rem)",
    );
    expect(shared.get("flex-basis")).toBe("100%");
  });

  it("keeps the facts on one line in a wide toolbar", () => {
    const facts = readDeclarations(rules, ".facts");

    expect(facts.get("flex-wrap")).toBeUndefined();
    expect(facts.get("min-inline-size")).toBe("0");
  });

  it("gives the root only the room the count and the lines leave", () => {
    const root = readDeclarations(rules, ".root");

    expect(root.get("flex")).toBe("1 1 0");
    expect(root.get("max-inline-size")).toBe("max-content");
    expect(root.get("min-inline-size")).toBe("0");
    expect(root.get("text-overflow")).toBe("ellipsis");
  });

  it("shortens a count with no room left, never runs it under the controls", () => {
    const count = readDeclarations(rules, ".count");

    expect(count.get("flex")).toBe("0 1 auto");
    expect(count.get("min-inline-size")).toBe("0");
    expect(count.get("text-overflow")).toBe("ellipsis");
  });
});
