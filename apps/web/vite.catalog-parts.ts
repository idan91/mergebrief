import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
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

/** The mode vitest gives the config it loads. */
const UNIT_TEST_MODE = "test";

function isCatalogPartName(name: string): name is CatalogPartName {
  return PART_NAMES.includes(name);
}

function readCatalog(catalogPath: string): CatalogTree {
  const catalog: CatalogTree = JSON.parse(readFileSync(catalogPath, "utf8"));
  return catalog;
}

/**
 * Serves `virtual:catalog-part/<name>`: the English catalog cut into the part
 * every page loads and the parts one page loads, so the one authored file
 * stays the source and a page downloads only the text it can render. A unit
 * test renders a component without its route, so there the root part holds
 * every key.
 */
export function catalogParts(): Plugin {
  const catalogPath = createRequire(import.meta.url).resolve(
    "i18n/locales/en.json",
  );
  let wholeInRoot = false;

  return {
    name: "catalog-parts",
    configResolved(config) {
      wholeInRoot = config.mode === UNIT_TEST_MODE;
    },
    resolveId(id) {
      return id.startsWith(PART_MODULE_PREFIX) ? `\0${id}` : undefined;
    },
    load(id) {
      if (!id.startsWith(RESOLVED_PREFIX)) {
        return undefined;
      }
      const name = id.slice(RESOLVED_PREFIX.length);
      if (!isCatalogPartName(name)) {
        throw new Error(`Unknown catalog part "${name}".`);
      }

      this.addWatchFile(catalogPath);
      const catalog = readCatalog(catalogPath);
      const wholeCatalog = wholeInRoot && name === CatalogPartNames.ROOT;
      const text = wholeCatalog ? catalog : splitCatalog(catalog)[name];
      const part: ServedCatalogPart = { id: buildCatalogPartId(name), text };
      return `export default ${JSON.stringify(part)};`;
    },
  };
}
