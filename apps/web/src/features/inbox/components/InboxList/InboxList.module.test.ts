import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const STYLESHEET = fileURLToPath(
  new URL("./InboxList.module.scss", import.meta.url),
);
const EMPTY_BLOCK = fileURLToPath(
  new URL(
    "../../../../components/EmptyBlock/EmptyBlock.module.scss",
    import.meta.url,
  ),
);

describe("InboxList", () => {
  const rules = parseCompiledRules(compileStylesheet(STYLESHEET));

  it("gives what stands for the rows the list's own frame", () => {
    const list = readDeclarations(rules, ".lists");
    const panel = readDeclarations(
      parseCompiledRules(compileStylesheet(EMPTY_BLOCK)),
      ".block[data-variant=panel]",
    );

    expect(list.get("border")).toBe("1px solid var(--color-line)");
    expect(list.get("border-radius")).toBe("var(--radius-lg)");
    expect(list.get("background")).toBe("var(--color-surface-1)");
    for (const property of ["border", "border-radius", "background"]) {
      expect(panel.get(property)).toBe(list.get(property));
    }
  });

  it("draws no frame while there is nothing to stand for the rows", () => {
    const empty = readDeclarations(rules, ".missing:empty");

    expect(empty.get("display")).toBe("none");
  });
});
