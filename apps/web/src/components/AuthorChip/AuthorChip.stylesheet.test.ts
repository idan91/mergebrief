import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const STYLESHEET = fileURLToPath(
  new URL("./AuthorChip.module.scss", import.meta.url),
);

describe("AuthorChip", () => {
  const rules = parseCompiledRules(compileStylesheet(STYLESHEET));

  it("ends a login its slot cannot hold with an ellipsis", () => {
    const chip = readDeclarations(rules, ".chip");
    const login = readDeclarations(rules, ".login");

    expect(chip.get("white-space")).toBe("nowrap");
    expect(login.get("min-inline-size")).toBe("0");
    expect(login.get("overflow")).toBe("hidden");
    expect(login.get("text-overflow")).toBe("ellipsis");
  });
});
