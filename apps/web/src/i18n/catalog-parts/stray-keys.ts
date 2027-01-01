import { ROOT_ROUTE_ID } from "../../utils/built-routes/consts";
import type { BuiltRouteFiles } from "../../utils/built-routes/types";
import { findCatalogPart } from ".";
import {
  CATALOG_PART_ID_START,
  PAGE_CATALOG_PARTS,
  UNRENDERED_SUBTREES,
} from "./consts";
import {
  CatalogPartNames,
  type BuiltFileReader,
  type CatalogPartName,
  type CatalogTree,
  type StrayCatalogKey,
} from "./types";

const ASSETS_DIR = "/assets/";
const IMPORTED_FILE = /(?:from|import)\s*\(?\s*["'`]\.\/([^"'`]+\.js)["'`]/g;
/** Without the call form: a file named this way has run before the file that names it. */
const IMPORTED_FIRST_FILE = /(?:from|import)\s*["'`]\.\/([^"'`]+\.js)["'`]/g;

/** The files one starting file brings, and the parts in place before any of them renders. */
interface RouteFileGroup {
  readonly route: string;
  readonly files: ReadonlySet<string>;
  readonly loadedParts: ReadonlySet<string>;
}

function buildKeyPattern(): RegExp {
  const pageSubtrees = PAGE_CATALOG_PARTS.flatMap((part) => part.subtrees);
  const subtrees = [...pageSubtrees, ...UNRENDERED_SUBTREES];
  const sections = subtrees.map((subtree) => subtree.split(".")[0] ?? subtree);
  return new RegExp(`["'\`]((?:${sections.join("|")})\\.[A-Za-z0-9_.-]*)`, "g");
}

function buildPartIdPattern(): RegExp {
  const names = Object.values(CatalogPartNames);
  return new RegExp(`${CATALOG_PART_ID_START}(${names.join("|")})\\b`, "g");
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

function listImportedFiles(source: string, importPattern: RegExp): string[] {
  const matches = [...source.matchAll(importPattern)];
  return matches.map((match) => `${ASSETS_DIR}${match[1] ?? ""}`);
}

/** The starting files and every file the pattern finds them importing, stopping at the files left out. */
function collectFiles(
  start: readonly string[],
  leftOut: ReadonlySet<string>,
  readFile: BuiltFileReader,
  importPattern: RegExp,
): Set<string> {
  const files = new Set<string>();
  const queue = start.filter((file) => file.endsWith(".js"));
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    const isSkipped = files.has(file) || leftOut.has(file);
    if (isSkipped) {
      continue;
    }
    files.add(file);
    const imported = listImportedFiles(readFile(file), importPattern);
    queue.push(...imported);
  }
  return files;
}

function listLoadedParts(
  files: ReadonlySet<string>,
  readFile: BuiltFileReader,
): Set<string> {
  const loadedParts = new Set<string>();
  for (const file of files) {
    const matches = readFile(file).matchAll(buildPartIdPattern());
    for (const match of matches) {
      loadedParts.add(match[1] ?? "");
    }
  }
  return loadedParts;
}

/** The files no other of them imports: the router asks for each by itself. */
function listStartingFiles(
  files: ReadonlySet<string>,
  readFile: BuiltFileReader,
): string[] {
  const imported = new Set<string>();
  for (const file of files) {
    const targets = listImportedFiles(readFile(file), IMPORTED_FILE);
    for (const target of targets) {
      imported.add(target);
    }
  }
  return [...files].filter((file) => !imported.has(file));
}

/**
 * A route's files by the starting file that brings them: its page, its error
 * screen. A starting file is covered by the parts that ran before it renders,
 * so a part a file only imports on demand, or one another starting file loads,
 * does not count. A file none of them reaches stands as its own start.
 */
function listFileGroups(
  route: string,
  preloads: readonly string[],
  root: RouteFileGroup,
  readFile: BuiltFileReader,
): RouteFileGroup[] {
  const files = collectFiles(preloads, root.files, readFile, IMPORTED_FILE);
  const groups: RouteFileGroup[] = [];
  const grouped = new Set<string>();
  const candidates = [...listStartingFiles(files, readFile), ...files];
  for (const startingFile of candidates) {
    if (grouped.has(startingFile)) {
      continue;
    }
    const start = [startingFile];
    const group = collectFiles(start, root.files, readFile, IMPORTED_FILE);
    const ranFirst = collectFiles(
      start,
      root.files,
      readFile,
      IMPORTED_FIRST_FILE,
    );
    const ownParts = listLoadedParts(ranFirst, readFile);
    for (const file of group) {
      grouped.add(file);
    }
    groups.push({
      route,
      files: group,
      loadedParts: new Set([...root.loadedParts, ...ownParts]),
    });
  }
  return groups;
}

/**
 * What the key literals in a built file's text can read from, by literal: a
 * page's part, or no part at all for a key the web app does not ship. The root
 * part is everywhere, so it is left out.
 */
function listPartReads(
  catalog: CatalogTree,
  source: string,
): Map<string, Set<CatalogPartName | undefined>> {
  const reads = new Map<string, Set<CatalogPartName | undefined>>();
  for (const match of source.matchAll(buildKeyPattern())) {
    const literal = match[1] ?? "";
    const parts = new Set<CatalogPartName | undefined>();
    for (const key of listCatalogKeysFrom(catalog, literal)) {
      const part = findCatalogPart(key);
      if (part !== CatalogPartNames.ROOT) {
        parts.add(part);
      }
    }
    if (parts.size > 0) {
      reads.set(literal, parts);
    }
  }
  return reads;
}

/** One file's reads from a part that is not in place when the file renders, or from no part. */
function listStrayReads(
  reads: ReadonlyMap<string, ReadonlySet<CatalogPartName | undefined>>,
  place: Pick<StrayCatalogKey, "route" | "file">,
  loadedParts: ReadonlySet<string>,
): StrayCatalogKey[] {
  const strays: StrayCatalogKey[] = [];
  for (const [key, parts] of reads) {
    for (const part of parts) {
      const isLoaded = part !== undefined && loadedParts.has(part);
      if (!isLoaded) {
        strays.push({ ...place, key, part });
      }
    }
  }
  return strays;
}

function listGroupStrays(
  catalog: CatalogTree,
  group: RouteFileGroup,
  readFile: BuiltFileReader,
): StrayCatalogKey[] {
  const strays: StrayCatalogKey[] = [];
  for (const file of group.files) {
    const reads = listPartReads(catalog, readFile(file));
    const place = { route: group.route, file };
    strays.push(...listStrayReads(reads, place, group.loadedParts));
  }
  return strays;
}

/** The root's own files: every route loads them first, so they count once, for the root. */
function groupRootFiles(
  routes: Readonly<Record<string, BuiltRouteFiles>>,
  pageFiles: ReadonlySet<string>,
  readFile: BuiltFileReader,
): RouteFileGroup {
  const preloads = routes[ROOT_ROUTE_ID]?.preloads ?? [];
  const files = collectFiles(preloads, pageFiles, readFile, IMPORTED_FILE);
  const ranFirst = collectFiles(
    preloads,
    pageFiles,
    readFile,
    IMPORTED_FIRST_FILE,
  );
  const loadedParts = listLoadedParts(ranFirst, readFile);
  return { route: ROOT_ROUTE_ID, files, loadedParts };
}

/**
 * Every key a built file reads where its text is not loaded: a key of a page's
 * part where that part is missing, and a key the web app ships in no part.
 * What a route may read is what its built files carry: a route that stops
 * adding its part stops carrying it, and its reads are named here.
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
  const root = groupRootFiles(routes, pageFiles, readFile);
  const pageGroups = pageRoutes.flatMap(([route, files]) =>
    listFileGroups(route, files.preloads ?? [], root, readFile),
  );

  const strays = new Map<string, StrayCatalogKey>();
  for (const group of [root, ...pageGroups]) {
    for (const stray of listGroupStrays(catalog, group, readFile)) {
      const { route, file, key, part } = stray;
      strays.set([route, file, key, part].join(" "), stray);
    }
  }
  return [...strays.values()];
}
