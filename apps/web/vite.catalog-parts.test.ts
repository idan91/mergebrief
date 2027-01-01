import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { en, RESOURCES } from "i18n";
import { describe, expect, it } from "vitest";

import { splitCatalog } from "./src/i18n/catalog-parts";
import type { ServedCatalogPart } from "./src/i18n/catalog-parts/types";
import { catalogParts } from "./vite.catalog-parts";

const PLUGIN_CONTEXT = { addWatchFile: () => undefined };
const MODULE_START = "export default ";
const BUILD_MODE = "production";
const UNIT_TEST_MODE = "test";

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
  const part: ServedCatalogPart = JSON.parse(
    String(source).slice(MODULE_START.length, -1),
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

    expect(loadPart("root", BUILD_MODE)).toEqual({
      id: "catalog-part/root",
      textByLocale: { en: parts.root },
    });
    expect(loadPart("settings", BUILD_MODE)).toEqual({
      id: "catalog-part/settings",
      textByLocale: { en: parts.settings },
    });
    expect(loadPart("brief", BUILD_MODE)).toEqual({
      id: "catalog-part/brief",
      textByLocale: { en: parts.brief },
    });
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
    expect(loadPart("root", UNIT_TEST_MODE)).toEqual({
      id: "catalog-part/root",
      textByLocale: { en },
    });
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
});
