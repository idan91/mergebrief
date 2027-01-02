import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

const FACE = /@font-face\s*\{([^}]*)\}/g;

/** Each fallback face's declarations, keyed by its weight. */
function readFallbackFaces(): Map<string, string> {
  const path = fileURLToPath(new URL("./_font-fallback.scss", import.meta.url));
  const css = compileStylesheet(path);
  const faces = new Map<string, string>();
  for (const [, body = ""] of css.matchAll(FACE)) {
    const weight = /font-weight:\s*(\d+)/.exec(body)?.[1] ?? "";
    faces.set(weight, body);
  }
  return faces;
}

describe("sans fallback faces", () => {
  it("draws a local font at a matched width for each weight the app loads", () => {
    const faces = readFallbackFaces();

    expect([...faces.keys()]).toEqual(["400", "500", "600"]);
    for (const body of faces.values()) {
      expect(body).toContain('font-family: "IBM Plex Sans Fallback"');
      expect(body).toMatch(/src:\s*local\("Arial/);
      expect(body).toMatch(/size-adjust:\s*[\d.]+%/);
      expect(body).toMatch(/ascent-override:\s*[\d.]+%/);
      expect(body).toMatch(/descent-override:\s*[\d.]+%/);
    }
  });

  it("gives the 600 weight a bold local face, so no browser fakes the bold", () => {
    const faces = readFallbackFaces();

    expect(faces.get("600")).toContain('local("Arial Bold")');
    expect(faces.get("400")).not.toContain("Bold");
  });

  it("stands second in the sans stack, ahead of the system fonts", () => {
    const path = fileURLToPath(new URL("./tokens.scss", import.meta.url));
    const rules = parseCompiledRules(compileStylesheet(path));
    const sans = readDeclarations(rules, ":root").get("--font-sans") ?? "";
    const families = sans.split(",").map((family) => family.trim());

    expect(families.slice(0, 3)).toEqual([
      '"IBM Plex Sans"',
      '"IBM Plex Sans Fallback"',
      "-apple-system",
    ]);
  });
});
