import { ROOT_ROUTE_ID } from "../../utils/built-routes/consts";
import type { BuiltRouteFiles } from "../../utils/built-routes/types";
import { findCatalogPart } from ".";
import { PAGE_CATALOG_PARTS, ROUTE_CATALOG_PARTS } from "./consts";
import {
  CatalogPartNames,
  type BuiltFileReader,
  type CatalogPartName,
  type CatalogTree,
  type StrayCatalogKey,
} from "./types";

const ASSETS_DIR = "/assets/";
const IMPORTED_FILE = /(?:from|import)\s*\(?\s*["']\.\/([^"']+\.js)["']/g;

function buildKeyPattern(): RegExp {
  const sections = PAGE_CATALOG_PARTS.flatMap((part) =>
    part.subtrees.map((subtree) => subtree.split(".")[0] ?? subtree),
  );
  return new RegExp(`["'\`]((?:${sections.join("|")})\\.[A-Za-z0-9_.-]*)`, "g");
}

function listLeafKeys(tree: string | CatalogTree, path: string): string[] {
  if (typeof tree === "string") {
    return [path];
  }
  return Object.entries(tree).flatMap(([name, child]) =>
    listLeafKeys(child, `${path}.${name}`),
  );
}

/**
 * Every catalog key that starts with the dotted text: the key itself, or all
 * the keys a built key with that fixed start can name.
 */
export function listCatalogKeysFrom(
  catalog: CatalogTree,
  text: string,
): string[] {
  const segments = text.split(".");
  const last = segments.pop() ?? "";
  let branch: CatalogTree = catalog;
  for (const segment of segments) {
    const child = branch[segment];
    if (typeof child !== "object") {
      return [];
    }
    branch = child;
  }

  const parentPath = segments.join(".");
  return Object.entries(branch)
    .filter(([name]) => name.startsWith(last))
    .flatMap(([name, child]) => listLeafKeys(child, `${parentPath}.${name}`));
}

function listImportedFiles(source: string): string[] {
  const matches = [...source.matchAll(IMPORTED_FILE)];
  return matches.map((match) => `${ASSETS_DIR}${match[1] ?? ""}`);
}

/** The starting files and every file they import, stopping at the files left out. */
function collectFiles(
  start: readonly string[],
  leftOut: ReadonlySet<string>,
  readFile: BuiltFileReader,
): Set<string> {
  const files = new Set<string>();
  const queue = start.filter((file) => file.endsWith(".js"));
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    const isSkipped = files.has(file) || leftOut.has(file);
    if (isSkipped) {
      continue;
    }
    files.add(file);
    queue.push(...listImportedFiles(readFile(file)));
  }
  return files;
}

/** The page parts the key literals in a built file's text can read from, by literal. */
function listPagePartReads(
  catalog: CatalogTree,
  source: string,
): Map<string, Set<CatalogPartName>> {
  const reads = new Map<string, Set<CatalogPartName>>();
  for (const match of source.matchAll(buildKeyPattern())) {
    const literal = match[1] ?? "";
    const parts = new Set<CatalogPartName>();
    for (const key of listCatalogKeysFrom(catalog, literal)) {
      const part = findCatalogPart(key);
      if (part !== undefined && part !== CatalogPartNames.ROOT) {
        parts.add(part);
      }
    }
    if (parts.size > 0) {
      reads.set(literal, parts);
    }
  }
  return reads;
}

/** One file's reads from a part its route does not load. */
function listStrayReads(
  reads: ReadonlyMap<string, ReadonlySet<CatalogPartName>>,
  place: Pick<StrayCatalogKey, "route" | "file">,
  allowed: readonly CatalogPartName[],
): StrayCatalogKey[] {
  const strays: StrayCatalogKey[] = [];
  for (const [key, parts] of reads) {
    for (const part of parts) {
      if (!allowed.includes(part)) {
        strays.push({ ...place, key, part });
      }
    }
  }
  return strays;
}

/**
 * Every key of a page's part that a built file reads on a route that does not
 * load that part. The root's files count for every route, so they may read the
 * root part alone.
 */
export function findStrayCatalogKeys(
  catalog: CatalogTree,
  routes: Readonly<Record<string, BuiltRouteFiles>>,
  readFile: BuiltFileReader,
): StrayCatalogKey[] {
  const pageRoutes = Object.entries(routes).filter(
    ([route]) => route !== ROOT_ROUTE_ID,
  );
  const pageFiles = new Set(
    pageRoutes.flatMap(([, files]) => files.preloads ?? []),
  );
  const rootFiles = collectFiles(
    routes[ROOT_ROUTE_ID]?.preloads ?? [],
    pageFiles,
    readFile,
  );
  const allowedParts: Readonly<Record<string, readonly CatalogPartName[]>> =
    ROUTE_CATALOG_PARTS;
  const scans = [
    { route: ROOT_ROUTE_ID, files: rootFiles },
    ...pageRoutes.map(([route, files]) => ({
      route,
      files: collectFiles(files.preloads ?? [], rootFiles, readFile),
    })),
  ];

  const strays: StrayCatalogKey[] = [];
  for (const { route, files } of scans) {
    const allowed = allowedParts[route] ?? [];
    for (const file of files) {
      const reads = listPagePartReads(catalog, readFile(file));
      strays.push(...listStrayReads(reads, { route, file }, allowed));
    }
  }
  return strays;
}
