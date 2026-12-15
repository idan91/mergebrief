import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";
function readRules(name: string) {
  const path = fileURLToPath(new URL(name, import.meta.url));
  return parseCompiledRules(compileStylesheet(path));
}

it("keeps the phone file heading within the loading reserve", () => {
  const phone = "(width < 480px)";
  const rules = readRules("./FileRow.module.scss");
  const row = readDeclarations(rules, ".row", phone);
  expect(row.get("block-size")).toBe("auto");
  expect(row.get("min-block-size")).toBe("var(--wait-file-row-h)");
  expect(readDeclarations(rules, ".path", phone).get("grid-column")).toBe(
    "2/-1",
  );
  expect(readDeclarations(rules, ".name", phone).get("direction")).toBe("rtl");
});
