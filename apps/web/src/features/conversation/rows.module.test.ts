import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { FLASH_ATTRIBUTE } from "./components/ConversationSection/hooks/useThreadLanding";
import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

it("wraps inline and discussion actions at their natural width", () => {
  const path = fileURLToPath(new URL("./rows.module.scss", import.meta.url));
  const rules = parseCompiledRules(compileStylesheet(path));
  const actions = readDeclarations(rules, ".threadActions");
  expect(actions.get("display")).toBe("flex");
  expect(actions.get("flex-wrap")).toBe("wrap");
});

it("flashes the thread a link lands on", () => {
  const path = fileURLToPath(new URL("./rows.module.scss", import.meta.url));
  const rules = parseCompiledRules(compileStylesheet(path));
  const landed = readDeclarations(rules, `.row[${FLASH_ATTRIBUTE}] > .thread`);
  expect(landed.get("animation")).toContain("var(--motion-flash)");
});
