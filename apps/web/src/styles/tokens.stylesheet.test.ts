import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

it("reserves two lines for phone file headers during loading", () => {
  const path = fileURLToPath(new URL("./tokens.scss", import.meta.url));
  const rules = parseCompiledRules(compileStylesheet(path));
  const phone = readDeclarations(rules, ":root", "(width < 480px)");
  expect(phone.get("--wait-file-row-h")).toBe("4rem");
});
