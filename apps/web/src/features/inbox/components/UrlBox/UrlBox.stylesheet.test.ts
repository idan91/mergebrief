import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(new URL("./UrlBox.module.scss", import.meta.url));
const HOUSE_CURVE = "var(--ease-out)";
const FOCUS_DURATION = "var(--motion-fast)";

describe("UrlBox stylesheet", () => {
  const rules = parseCompiledRules(compileStylesheet(SHEET));

  it("moves the focus fill and ring fast on the house curve", () => {
    const parts =
      readDeclarations(rules, ".form").get("transition")?.split(",") ?? [];

    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part).toContain(FOCUS_DURATION);
      expect(part).toContain(HOUSE_CURVE);
    }
  });
});
