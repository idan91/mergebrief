import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { en, RESOURCES } from "i18n";
import { describe, expect, it, vi } from "vitest";
import rootPart from "virtual:catalog-part/root";
import settingsPart from "virtual:catalog-part/settings";

import { splitCatalog } from "./src/i18n/catalog-parts";
import {
  CatalogPartNames,
  type ServedCatalogPart,
} from "./src/i18n/catalog-parts/types";
import { addCatalogPart } from "./src/i18n/I18nProvider";
import { catalogParts } from "./vite.catalog-parts";

vi.mock("./src/i18n/I18nProvider", () => ({ addCatalogPart: vi.fn() }));

const PLUGIN_CONTEXT = { addWatchFile: () => undefined };
const PART_LINE_START = "const part = ";
const BUILD_MODE = "production";
const UNIT_TEST_MODE = "test";
const ENGLISH = "en";

const ENGLISH_CATALOG = {
  shell: { signIn: "Sign in" },
  instance: { sections: { label: "Sections", overview: "Overview" } },
};
const FRENCH_CATALOG = { instance: { sections: { label: "Rubriques" } } };

function readHook(hook: unknown): (argument: unknown) => unknown {
  if (typeof hook !== "function") {
    throw new Error("The plugin hook is not a function.");
  }
  return (argument) => Reflect.apply(hook, PLUGIN_CONTEXT, [argument]);
}

function makePlugin(mode: string, localesDir?: string) {
  const plugin = catalogParts(localesDir);
  readHook(plugin.configResolved)({ mode });
  return plugin;
}

/** The part as its module serves it, from the i18n package's catalogs unless a folder is given. */
function loadPart(
  name: string,
  mode: string,
  localesDir?: string,
): ServedCatalogPart {
  const plugin = makePlugin(mode, localesDir);
  const resolved = readHook(plugin.resolveId)(`virtual:catalog-part/${name}`);
  const source = readHook(plugin.load)(String(resolved));
  const lines = String(source).split("\n");
  const partLine = lines.find((line) => line.startsWith(PART_LINE_START));
  const part: ServedCatalogPart = JSON.parse(
    String(partLine).slice(PART_LINE_START.length, -1),
  );
  return part;
}

/** A folder of catalogs: English whole, and a second locale translated in part. */
function writePartialLocale(): string {
  const localesDir = mkdtempSync(join(tmpdir(), "locales-"));
  writeFileSync(join(localesDir, "en.json"), JSON.stringify(ENGLISH_CATALOG));
  writeFileSync(join(localesDir, "fr.json"), JSON.stringify(FRENCH_CATALOG));
  return localesDir;
}

describe("catalogParts", () => {
  it("serves each part of the English catalog as a module", () => {
    const parts = splitCatalog(en);

    for (const name of Object.values(CatalogPartNames)) {
      const served = loadPart(name, BUILD_MODE);

      expect(served.id, name).toBe(`catalog-part/${name}`);
      expect(served.textByLocale[ENGLISH], name).toEqual(parts[name]);
    }
  });

  it("serves the locales the i18n package registers", () => {
    const served = loadPart("root", BUILD_MODE);
    const registered = Object.keys(RESOURCES).toSorted();

    expect(Object.keys(served.textByLocale)).toEqual(registered);
  });

  it("serves a second locale's share of each part as far as it goes", () => {
    const localesDir = writePartialLocale();

    expect(loadPart("settings", BUILD_MODE, localesDir)).toEqual({
      id: "catalog-part/settings",
      textByLocale: {
        en: { instance: ENGLISH_CATALOG.instance },
        fr: FRENCH_CATALOG,
      },
    });
    expect(loadPart("root", BUILD_MODE, localesDir)).toEqual({
      id: "catalog-part/root",
      textByLocale: { en: { shell: ENGLISH_CATALOG.shell }, fr: {} },
    });
  });

  it("serves every locale whole as the root part for the unit tests", () => {
    const localesDir = writePartialLocale();

    expect(loadPart("root", UNIT_TEST_MODE, localesDir)).toEqual({
      id: "catalog-part/root",
      textByLocale: { en: ENGLISH_CATALOG, fr: FRENCH_CATALOG },
    });
  });

  it("serves the whole catalog as the root part for the unit tests", () => {
    const served = loadPart("root", UNIT_TEST_MODE);

    expect(served.textByLocale[ENGLISH]).toEqual(en);
  });

  it("leaves every other module to the next plugin", () => {
    const plugin = makePlugin(BUILD_MODE);

    expect(readHook(plugin.resolveId)("react")).toBeUndefined();
    expect(readHook(plugin.load)("react")).toBeUndefined();
  });

  it("refuses a part nobody defined", () => {
    expect(() => loadPart("inbox", BUILD_MODE)).toThrow(
      'Unknown catalog part "inbox".',
    );
  });

  it("registers a page's part as its module loads, with no add call", () => {
    expect(settingsPart.id).toBe("catalog-part/settings");
    expect(addCatalogPart).toHaveBeenCalledWith(settingsPart);
  });

  it("loads the root part as text alone, since the instance starts from it", () => {
    expect(rootPart.id).toBe("catalog-part/root");
    expect(addCatalogPart).not.toHaveBeenCalledWith(rootPart);
  });
});
