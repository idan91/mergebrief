import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SHEET = fileURLToPath(
  new URL("./BriefView.module.scss", import.meta.url),
);
const HOUSE_CURVE = "var(--ease-out)";

describe("BriefView stylesheet", () => {
  const rules = parseCompiledRules(compileStylesheet(SHEET));

  it("dims the pending reading column on the house curve", () => {
    const parts =
      readDeclarations(rules, ".readingColumn")
        .get("transition")
        ?.split(",")
        .map((part) => part.trim()) ?? [];
    const dim = parts.find((part) => part.startsWith("opacity"));

    expect(dim).toContain(HOUSE_CURVE);
  });
});
