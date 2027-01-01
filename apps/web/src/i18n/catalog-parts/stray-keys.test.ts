import { describe, expect, it } from "vitest";

import { ROOT_ROUTE_ID } from "../../utils/built-routes/consts";
import type { BuiltRouteFiles } from "../../utils/built-routes/types";
import { findStrayCatalogKeys, listCatalogKeysFrom } from "./stray-keys";
import { CatalogPartNames, type CatalogTree } from "./types";

const CATALOG: CatalogTree = {
  shell: { signIn: "Sign in" },
  instance: {
    sections: { label: "Sections", overview: "Overview" },
    connections: { notice: { open: "Open Connections" } },
  },
  brief: { title: "Brief", count_one: "{{count}} brief" },
};

const ROOT_FILE = "/assets/root.js";
const INBOX_FILE = "/assets/inbox.js";
const SETTINGS_FILE = "/assets/settings.js";
const LAZY_FILE = "/assets/lazy.js";

function findStrays(files: Readonly<Record<string, string>>) {
  const routes: Record<string, BuiltRouteFiles> = {
    [ROOT_ROUTE_ID]: { preloads: [ROOT_FILE] },
    "/": { preloads: [INBOX_FILE] },
    "/settings": { preloads: [SETTINGS_FILE] },
  };
  return findStrayCatalogKeys(CATALOG, routes, (file) => files[file] ?? "");
}

describe("listCatalogKeysFrom", () => {
  it("names a whole key", () => {
    expect(listCatalogKeysFrom(CATALOG, "brief.title")).toEqual([
      "brief.title",
    ]);
  });

  it("names every key a built key with that start can reach", () => {
    expect(listCatalogKeysFrom(CATALOG, "instance.sections.")).toEqual([
      "instance.sections.label",
      "instance.sections.overview",
    ]);
    expect(listCatalogKeysFrom(CATALOG, "brief.count")).toEqual([
      "brief.count_one",
    ]);
  });

  it("names nothing for text the catalog does not hold", () => {
    expect(listCatalogKeysFrom(CATALOG, "brief.module.scss")).toEqual([]);
  });
});

describe("findStrayCatalogKeys", () => {
  it("passes a page that reads its own part and the root part", () => {
    const strays = findStrays({
      [ROOT_FILE]: 't("shell.signIn")',
      [INBOX_FILE]: 't("instance.connections.notice.open")',
      [SETTINGS_FILE]: 't("instance.sections.label")',
    });

    expect(strays).toEqual([]);
  });

  it("names a root file that reads a page's part", () => {
    const strays = findStrays({ [ROOT_FILE]: 't("instance.sections.label")' });

    expect(strays).toEqual([
      {
        route: ROOT_ROUTE_ID,
        file: ROOT_FILE,
        key: "instance.sections.label",
        part: CatalogPartNames.SETTINGS,
      },
    ]);
  });

  it("names a page that reads another page's part through a built key", () => {
    const strays = findStrays({
      [INBOX_FILE]: "t(`instance.sections.${section}`)",
    });

    expect(strays).toEqual([
      {
        route: "/",
        file: INBOX_FILE,
        key: "instance.sections.",
        part: CatalogPartNames.SETTINGS,
      },
    ]);
  });

  it("follows a page's imports to the files it loads on demand", () => {
    const strays = findStrays({
      [INBOX_FILE]: 'const open=()=>import("./lazy.js")',
      [LAZY_FILE]: 't("brief.title")',
    });

    expect(strays).toEqual([
      {
        route: "/",
        file: LAZY_FILE,
        key: "brief.title",
        part: CatalogPartNames.BRIEF,
      },
    ]);
  });

  it("counts a file for the root when the root imports it", () => {
    const strays = findStrays({
      [ROOT_FILE]: 'import"./lazy.js";const page=()=>import("./settings.js")',
      [LAZY_FILE]: 't("brief.title")',
      [SETTINGS_FILE]: 'import"./lazy.js";t("instance.sections.label")',
    });

    expect(strays).toEqual([
      {
        route: ROOT_ROUTE_ID,
        file: LAZY_FILE,
        key: "brief.title",
        part: CatalogPartNames.BRIEF,
      },
    ]);
  });
});
