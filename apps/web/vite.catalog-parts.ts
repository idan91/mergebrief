import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

import { buildCatalogPartId, splitCatalog } from "./src/i18n/catalog-parts";
import {
  CatalogPartNames,
  type CatalogPartName,
  type CatalogTree,
  type ServedCatalogPart,
} from "./src/i18n/catalog-parts/types";

const PART_MODULE_PREFIX = "virtual:catalog-part/";
const RESOLVED_PREFIX = `\0${PART_MODULE_PREFIX}`;
const PART_NAMES: readonly string[] = Object.values(CatalogPartNames);
const CATALOG_FILE_ENDING = ".json";
const PROVIDER_PATH = fileURLToPath(
  new URL("./src/i18n/I18nProvider.tsx", import.meta.url),
);
const PART_EXPORT = "export default part;";

/** The mode vitest gives the config it loads. */
const UNIT_TEST_MODE = "test";

function isCatalogPartName(name: string): name is CatalogPartName {
  return PART_NAMES.includes(name);
}

function readCatalog(catalogPath: string): CatalogTree {
  const catalog: CatalogTree = JSON.parse(readFileSync(catalogPath, "utf8"));
  return catalog;
}

/** The folder of the i18n package that holds one `<locale id>.json` per locale. */
function resolveLocalesDir(): string {
  const englishPath = createRequire(import.meta.url).resolve(
    "i18n/locales/en.json",
  );
  return dirname(englishPath);
}

function listCatalogPaths(localesDir: string): string[] {
  const names = readdirSync(localesDir).filter((name) =>
    name.endsWith(CATALOG_FILE_ENDING),
  );
  return names.toSorted().map((name) => join(localesDir, name));
}

/**
 * A part's module. A page's part adds itself to the app's instance as its
 * module loads, so a built file that carries the part has its text in place
 * before anything in that file renders. The instance starts from the root
 * part and imports it, so that module is the text alone.
 */
function buildPartModule(part: ServedCatalogPart, isRoot: boolean): string {
  const declaration = `const part = ${JSON.stringify(part)};`;
  if (isRoot) {
    return [declaration, PART_EXPORT].join("\n");
  }
  const providerImport = `import { addCatalogPart } from ${JSON.stringify(PROVIDER_PATH)};`;
  const lines = [
    providerImport,
    declaration,
    "addCatalogPart(part);",
    PART_EXPORT,
  ];
  return lines.join("\n");
}

/**
 * Serves `virtual:catalog-part/<name>`: every locale's catalog cut into the
 * part every page loads and the parts one page loads, so the authored files
 * stay the source and a page downloads only the text it can render. A unit
 * test renders a component without its route, so there the root part holds
 * every key.
 */
export function catalogParts(localesDir: string = resolveLocalesDir()): Plugin {
  let wholeInRoot = false;

  return {
    name: "catalog-parts",
    configResolved(config) {
      wholeInRoot = config.mode === UNIT_TEST_MODE;
    },
    resolveId(id) {
      if (!id.startsWith(PART_MODULE_PREFIX)) {
        return undefined;
      }
      return `\0${id}`;
    },
    load(id) {
      if (!id.startsWith(RESOLVED_PREFIX)) {
        return undefined;
      }
      const name = id.slice(RESOLVED_PREFIX.length);
      if (!isCatalogPartName(name)) {
        throw new Error(`Unknown catalog part "${name}".`);
      }

      const isRoot = name === CatalogPartNames.ROOT;
      const wholeCatalog = wholeInRoot && isRoot;
      const textByLocale: Record<string, CatalogTree> = {};
      for (const catalogPath of listCatalogPaths(localesDir)) {
        this.addWatchFile(catalogPath);
        const catalog = readCatalog(catalogPath);
        const locale = basename(catalogPath, CATALOG_FILE_ENDING);
        textByLocale[locale] = wholeCatalog
          ? catalog
          : splitCatalog(catalog)[name];
      }
      const part: ServedCatalogPart = {
        id: buildCatalogPartId(name),
        textByLocale,
      };
      return buildPartModule(part, isRoot);
    },
  };
}
