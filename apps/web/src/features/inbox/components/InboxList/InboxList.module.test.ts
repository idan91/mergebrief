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

const ENTRANCE_ROWS = ".lists[data-first-load=true] .list > li";
const MOTION_MEDIA = "(prefers-reduced-motion: no-preference)";

describe("InboxList", () => {
  const rules = parseCompiledRules(compileStylesheet(STYLESHEET));

  it("starts the last row of any page within one slow beat", () => {
    const entrance = readDeclarations(rules, ENTRANCE_ROWS, MOTION_MEDIA);

    expect(entrance.get("animation-delay")).toBe(
      "calc(var(--index) * min(30ms, var(--motion-slow) / max(var(--rows) - 1, 1)))",
    );
  });

  it("shows the rows at once under reduced motion", () => {
    const entrance = readDeclarations(rules, ENTRANCE_ROWS);

    expect(entrance.size).toBe(0);
  });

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

  it("sets the panel's action off from the words above it", () => {
    const action = readDeclarations(
      parseCompiledRules(compileStylesheet(EMPTY_BLOCK)),
      ".block[data-variant=panel] > .action",
    );

    expect(action.get("margin-block-start")).toBe("var(--space-4)");
  });

  it("draws no frame while there is nothing to stand for the rows", () => {
    const empty = readDeclarations(rules, ".missing:empty");

    expect(empty.get("display")).toBe("none");
  });
});
