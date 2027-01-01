import { en } from "i18n";
import { describe, expect, it } from "vitest";

import { splitCatalog } from "./src/i18n/catalog-parts";
import { catalogParts } from "./vite.catalog-parts";

const PLUGIN_CONTEXT = { addWatchFile: () => undefined };
const MODULE_START = "export default ";
const BUILD_MODE = "production";
const UNIT_TEST_MODE = "test";

function readHook(hook: unknown): (argument: unknown) => unknown {
  if (typeof hook !== "function") {
    throw new Error("The plugin hook is not a function.");
  }
  return (argument) => Reflect.apply(hook, PLUGIN_CONTEXT, [argument]);
}

function makePlugin(mode: string) {
  const plugin = catalogParts();
  readHook(plugin.configResolved)({ mode });
  return plugin;
}

function loadPart(name: string, mode: string): unknown {
  const plugin = makePlugin(mode);
  const resolved = readHook(plugin.resolveId)(`virtual:catalog-part/${name}`);
  const source = readHook(plugin.load)(String(resolved));
  return JSON.parse(String(source).slice(MODULE_START.length, -1));
}

describe("catalogParts", () => {
  it("serves each part of the English catalog as a module", () => {
    const parts = splitCatalog(en);

    expect(loadPart("root", BUILD_MODE)).toEqual({
      id: "catalog-part/root",
      text: parts.root,
    });
    expect(loadPart("settings", BUILD_MODE)).toEqual({
      id: "catalog-part/settings",
      text: parts.settings,
    });
    expect(loadPart("brief", BUILD_MODE)).toEqual({
      id: "catalog-part/brief",
      text: parts.brief,
    });
  });

  it("serves the whole catalog as the root part for the unit tests", () => {
    expect(loadPart("root", UNIT_TEST_MODE)).toEqual({
      id: "catalog-part/root",
      text: en,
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
