import type { ValueOf } from "types/utils";

export const CatalogPartNames = {
  ROOT: "root",
  SETTINGS: "settings",
  BRIEF: "brief",
} as const;

export type CatalogPartName = ValueOf<typeof CatalogPartNames>;

/** A catalog or a subtree of one: nested objects with string leaves. */
export interface CatalogTree {
  readonly [key: string]: string | CatalogTree;
}

export type CatalogParts = Record<CatalogPartName, CatalogTree>;

/** The subtrees one page's part takes out of the root part, as dotted key paths. */
export interface PageCatalogPart {
  readonly name: CatalogPartName;
  readonly subtrees: readonly string[];
}

/** A built file's name, as the manifest writes it, to its text. */
export type BuiltFileReader = (file: string) => string;

/** A catalog key a built file reads on a route that does not load the key's part. */
export interface StrayCatalogKey {
  readonly route: string;
  readonly file: string;
  readonly key: string;
  readonly part: CatalogPartName;
}
