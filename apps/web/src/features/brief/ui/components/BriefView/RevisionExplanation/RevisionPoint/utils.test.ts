import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";
import { expect, it } from "vitest";
import { splitRevisionPoint } from "./utils";

it("keeps inline code together and retains all following sentences", () => {
  expect(
    splitRevisionPoint(
      "The error reads `Failed. Try again.` now. Refresh once. Keep the draft.",
    ),
  ).toEqual({
    headline: "The error reads `Failed. Try again.` now.",
    detail: "Refresh once. Keep the draft.",
  });
});

it("keeps a decimal and a dotted path in a single headline", () => {
  const headline = "The limit for settings.json is 1.5 MB.";
  expect(splitRevisionPoint(headline)).toEqual({ headline });
});

const sheet = join(
  dirname(fileURLToPath(import.meta.url)),
  "RevisionPoint.module.scss",
);
const rules = parseCompiledRules(compileStylesheet(sheet));

it.each([".stacked dd", ".values td"])(
  "preserves consecutive literal spaces in %s",
  (selector) => {
    const declarations = readDeclarations(rules, selector);
    expect(declarations.get("white-space")).toBe("pre-wrap");
  },
);
