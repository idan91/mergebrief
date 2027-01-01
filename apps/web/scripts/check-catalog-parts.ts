// A step of the web build: fails when a built file reads a catalog key on a
// route that does not load the key's part, where the page would show the key.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { findStrayCatalogKeys } from "../src/i18n/catalog-parts/stray-keys";
import type { CatalogTree } from "../src/i18n/catalog-parts/types";
import { readBuiltRouteManifest } from "../src/utils/built-routes";

const DIST_DIR = fileURLToPath(new URL("../dist", import.meta.url));
const CLIENT_DIR = join(DIST_DIR, "client");

function readCatalog(): CatalogTree {
  const catalogPath = createRequire(import.meta.url).resolve(
    "i18n/locales/en.json",
  );
  const catalog: CatalogTree = JSON.parse(readFileSync(catalogPath, "utf8"));
  return catalog;
}

const manifest = await readBuiltRouteManifest(DIST_DIR);
const strays = findStrayCatalogKeys(readCatalog(), manifest.routes, (file) =>
  readFileSync(join(CLIENT_DIR, file), "utf8"),
);

if (strays.length > 0) {
  const lines = strays.map(
    ({ route, file, key, part }) =>
      `  ${route}  ${file}  reads "${key}" of the ${part} part`,
  );
  process.stderr.write(
    `A page reads catalog keys it does not load. List the subtree in SHARED_SUBTREES, or give the route the part in ROUTE_CATALOG_PARTS (src/i18n/catalog-parts/consts.ts):\n${lines.join("\n")}\n`,
  );
  process.exit(1);
}
