import {
  CATALOG_PART_ID_START,
  PAGE_CATALOG_PARTS,
  SHARED_SUBTREES,
  UNRENDERED_SUBTREES,
} from "./consts";
import { catalogTreeSchema } from "./schemas";
import {
  CatalogPartNames,
  type CatalogPartId,
  type CatalogPartName,
  type CatalogParts,
  type CatalogTree,
} from "./types";

interface MutableCatalogTree {
  [key: string]: string | MutableCatalogTree;
}

function isWithin(key: string, subtree: string): boolean {
  const isBelow = key.startsWith(`${subtree}.`);
  const isInSubtree = key === subtree || isBelow;
  return isInSubtree;
}

function isWithinAny(key: string, subtrees: readonly string[]): boolean {
  return subtrees.some((subtree) => isWithin(key, subtree));
}

/** A locale file's text as a catalog; throws on anything but nested objects with string leaves. */
export function parseCatalog(source: string): CatalogTree {
  return catalogTreeSchema.parse(JSON.parse(source));
}

export function buildCatalogPartId(name: CatalogPartName): CatalogPartId {
  return `${CATALOG_PART_ID_START}${name}`;
}

/** The part a dotted key ships in; absent for a key the web app never renders. */
export function findCatalogPart(key: string): CatalogPartName | undefined {
  if (isWithinAny(key, UNRENDERED_SUBTREES)) {
    return undefined;
  }
  if (isWithinAny(key, SHARED_SUBTREES)) {
    return CatalogPartNames.ROOT;
  }
  const pagePart = PAGE_CATALOG_PARTS.find((part) =>
    isWithinAny(key, part.subtrees),
  );
  return pagePart?.name ?? CatalogPartNames.ROOT;
}

function writeLeaf(
  tree: MutableCatalogTree,
  path: readonly string[],
  text: string,
): void {
  let branch = tree;
  for (const segment of path.slice(0, -1)) {
    const child = branch[segment];
    const next = typeof child === "object" ? child : {};
    branch[segment] = next;
    branch = next;
  }
  const leaf = path.at(-1);
  if (leaf !== undefined) {
    branch[leaf] = text;
  }
}

function sortLeaves(
  tree: CatalogTree,
  path: readonly string[],
  parts: Record<CatalogPartName, MutableCatalogTree>,
): void {
  for (const [name, value] of Object.entries(tree)) {
    const childPath = [...path, name];
    if (typeof value !== "string") {
      sortLeaves(value, childPath, parts);
      continue;
    }
    const part = findCatalogPart(childPath.join("."));
    if (part !== undefined) {
      writeLeaf(parts[part], childPath, value);
    }
  }
}

/** The catalog cut into the part every page loads and the parts one page loads. */
export function splitCatalog(catalog: CatalogTree): CatalogParts {
  const parts = {
    [CatalogPartNames.ROOT]: {},
    [CatalogPartNames.SETTINGS]: {},
    [CatalogPartNames.BRIEF]: {},
  };
  sortLeaves(catalog, [], parts);
  return parts;
}
