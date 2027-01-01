import { en } from "i18n";
import { describe, expect, it } from "vitest";

import { findCatalogPart, parseCatalog, splitCatalog } from ".";
import {
  PAGE_CATALOG_PARTS,
  SHARED_SUBTREES,
  UNRENDERED_SUBTREES,
} from "./consts";
import { listCatalogKeysFrom } from "./stray-keys";
import { CatalogPartNames, type CatalogTree } from "./types";

const CATALOG: CatalogTree = {
  shell: { signIn: "Sign in" },
  instance: {
    sections: { label: "Sections" },
    connections: { notice: { open: "Open Connections" } },
  },
  brief: { shortcuts: { heading: "Shortcuts" }, title: "Brief" },
  entryComment: { heading: "No brief" },
};

function countLeaves(tree: CatalogTree): number {
  return listCatalogKeysFrom(tree, "").length;
}

describe("parseCatalog", () => {
  it("reads nested objects with string leaves", () => {
    expect(parseCatalog(JSON.stringify(CATALOG))).toEqual(CATALOG);
  });

  it("refuses a leaf that is no string", () => {
    const source = JSON.stringify({ shell: { signIn: ["Sign in"] } });

    expect(() => parseCatalog(source)).toThrow(/Invalid input/);
    expect(() => parseCatalog('"Sign in"')).toThrow(/Invalid input/);
  });
});

describe("findCatalogPart", () => {
  it("keeps a key no page part takes in the root part", () => {
    expect(findCatalogPart("shell.signIn")).toBe(CatalogPartNames.ROOT);
  });

  it("gives a page its own subtree", () => {
    expect(findCatalogPart("instance.sections.label")).toBe(
      CatalogPartNames.SETTINGS,
    );
    expect(findCatalogPart("brief.title")).toBe(CatalogPartNames.BRIEF);
  });

  it("keeps a subtree another page also reads in the root part", () => {
    expect(findCatalogPart("instance.connections.notice.open")).toBe(
      CatalogPartNames.ROOT,
    );
    expect(findCatalogPart("brief.shortcuts.heading")).toBe(
      CatalogPartNames.ROOT,
    );
  });

  it("matches whole segments, never the start of a longer name", () => {
    expect(findCatalogPart("briefError.generic")).toBe(CatalogPartNames.ROOT);
  });

  it("gives no part to text only the worker and the docs site render", () => {
    expect(findCatalogPart("entryComment.heading")).toBeUndefined();
  });
});

describe("splitCatalog", () => {
  it("cuts the catalog along the part each key ships in", () => {
    expect(splitCatalog(CATALOG)).toEqual({
      root: {
        shell: { signIn: "Sign in" },
        instance: { connections: { notice: { open: "Open Connections" } } },
        brief: { shortcuts: { heading: "Shortcuts" } },
      },
      settings: { instance: { sections: { label: "Sections" } } },
      brief: { brief: { title: "Brief" } },
    });
  });

  it("puts every key the web app renders in exactly one part", () => {
    const parts = splitCatalog(en);
    const unrendered = UNRENDERED_SUBTREES.flatMap((subtree) =>
      listCatalogKeysFrom(en, subtree),
    );
    const shipped =
      countLeaves(parts.root) +
      countLeaves(parts.settings) +
      countLeaves(parts.brief);

    expect(shipped + unrendered.length).toBe(countLeaves(en));
  });

  it.each([
    ...PAGE_CATALOG_PARTS.flatMap((part) => part.subtrees),
    ...SHARED_SUBTREES,
    ...UNRENDERED_SUBTREES,
  ])("%s names keys the catalog holds", (subtree) => {
    expect(listCatalogKeysFrom(en, subtree).length).toBeGreaterThan(0);
  });
});
