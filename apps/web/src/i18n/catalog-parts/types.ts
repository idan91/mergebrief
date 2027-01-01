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

export type CatalogPartId = `catalog-part/${string}`;

/**
 * One part of the catalog as its module hands it to the app: the part's text
 * in every locale the i18n package holds, as far as each locale is translated.
 */
export interface ServedCatalogPart {
  readonly id: CatalogPartId;
  readonly textByLocale: Readonly<Record<string, CatalogTree>>;
}

/** The subtrees one page's part takes out of the root part, as dotted key paths. */
export interface PageCatalogPart {
  readonly name: CatalogPartName;
  readonly subtrees: readonly string[];
}

/** A built file's name, as the manifest writes it, to its text. */
export type BuiltFileReader = (file: string) => string;

/** A catalog key a built file reads where the files loaded with it do not carry the key's text. */
export interface StrayCatalogKey {
  readonly route: string;
  readonly file: string;
  readonly key: string;
  /** Undefined for a key no part ships: only the worker and the docs site render it. */
  readonly part: CatalogPartName | undefined;
}
