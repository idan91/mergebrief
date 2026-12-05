import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const file = fileURLToPath(new URL("./TrackStep.module.scss", import.meta.url));
const rules = parseCompiledRules(compileStylesheet(file));

describe("TrackStep stylesheet", () => {
  it("fills a segment on the curve on-screen movement takes", () => {
    const fill = readDeclarations(rules, ".segment::before");

    expect(fill.get("transition")).toBe(
      "transform var(--motion-slow) var(--ease-in-out)",
    );
  });
});
