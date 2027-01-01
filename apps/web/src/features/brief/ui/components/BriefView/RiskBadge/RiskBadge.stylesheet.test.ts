import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const SURFACE = "../StoryView/GroupCard/RiskSurface";
const STYLESHEETS = [
  "./RiskBadge.module.scss",
  `${SURFACE}/FileRow/FileRow.module.scss`,
  `${SURFACE}/ResolvedFold/ResolvedFlagItem/ResolvedFlagItem.module.scss`,
].map((path) =>
  parseCompiledRules(
    compileStylesheet(fileURLToPath(new URL(path, import.meta.url))),
  ),
);

it("quiets a resolved chip with the floor text colour, never with opacity", () => {
  const [badge] = STYLESHEETS;
  const resolved = readDeclarations(
    badge ?? [],
    ".risk[data-color][data-resolved]",
  );

  expect(resolved.get("--badge-color")).toBe("var(--color-text-3)");
  for (const rules of STYLESHEETS) {
    expect(rules.some((rule) => rule.declarations.has("opacity"))).toBe(false);
  }
});
