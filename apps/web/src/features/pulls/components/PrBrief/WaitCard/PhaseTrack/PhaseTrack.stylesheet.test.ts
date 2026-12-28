import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
  readContainerDeclarations,
} from "@web/test/compiled-css";
function readRules(name: string) {
  const path = fileURLToPath(new URL(name, import.meta.url));
  return parseCompiledRules(compileStylesheet(path));
}

it("anchors a single compact status to the track", () => {
  const track = readRules("./PhaseTrack.module.scss");
  const steps = readDeclarations(track, ".steps");
  expect(steps.get("container-type")).toBe("inline-size");
  expect(steps.get("position")).toBe("relative");
  const rules = readRules("./TrackStep/TrackStep.module.scss");
  const narrow = "(width < 17.5rem)";
  const fallback = readContainerDeclarations(
    rules,
    ".compactStatus, .step[data-state=active] .label",
    narrow,
  );
  expect(readDeclarations(rules, ".compactStatus").get("display")).toBe("none");
  expect(fallback.get("display")).toBe("flex");
  expect(fallback.get("position")).toBe("absolute");
  expect(
    readContainerDeclarations(rules, ".step", narrow).get("position"),
  ).toBe("static");
});
