// A step of the web build: fails when a built file reads a catalog key on a
// route that does not load the key's part, where the page would show the key.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { parseCatalog } from "../src/i18n/catalog-parts";
import { findStrayCatalogKeys } from "../src/i18n/catalog-parts/stray-keys";
import type { CatalogTree } from "../src/i18n/catalog-parts/types";
import { readBuiltRouteManifest } from "../src/utils/built-routes";

const DIST_DIR = fileURLToPath(new URL("../dist", import.meta.url));
const CLIENT_DIR = join(DIST_DIR, "client");

function readCatalog(): CatalogTree {
  const catalogPath = createRequire(import.meta.url).resolve(
    "i18n/locales/en.json",
  );
  return parseCatalog(readFileSync(catalogPath, "utf8"));
}

function readClientFile(file: string): string {
  return readFileSync(join(CLIENT_DIR, file), "utf8");
}

const manifest = await readBuiltRouteManifest(DIST_DIR);
const strays = findStrayCatalogKeys(
  readCatalog(),
  manifest.routes,
  readClientFile,
);

if (strays.length > 0) {
  const lines = strays.map(({ route, file, key, part }) => {
    const source =
      part === undefined ? "which no part ships" : `of the ${part} part`;
    return `  ${route}  ${file}  reads "${key}" ${source}`;
  });
  process.stderr.write(
    `A built file reads catalog keys of a part that is not loaded where it renders. List the subtree in SHARED_SUBTREES (src/i18n/catalog-parts/consts.ts), or have the page or error component that renders first call the part's add function (src/i18n/route-catalogs) before it reads a key. A key no part ships sits in UNRENDERED_SUBTREES, the text only the worker and the docs site render:\n${lines.join("\n")}\n`,
  );
  process.exit(1);
}
