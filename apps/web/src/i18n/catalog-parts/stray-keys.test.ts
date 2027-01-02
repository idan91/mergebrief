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
  docsSite: { nav: { guide: "Guide", reference: "Reference" } },
  entryComment: { heading: "Brief ready" },
};

const ROOT_FILE = "/assets/root.js";
const INBOX_FILE = "/assets/inbox.js";
const SETTINGS_FILE = "/assets/settings.js";
const SETTINGS_ERROR_FILE = "/assets/settings-error.js";
const LAZY_FILE = "/assets/lazy.js";

/** A built file's own copy of the Settings part, as the part's module serves it. */
const SETTINGS_PART = 'add({id:"catalog-part/settings",text:{}});';
const SETTINGS_READ = 't("instance.sections.label")';
const SETTINGS_STRAY = {
  route: "/settings",
  key: "instance.sections.label",
  part: CatalogPartNames.SETTINGS,
};

function findStrays(
  files: Readonly<Record<string, string>>,
  settingsPreloads: readonly string[] = [SETTINGS_FILE],
) {
  const routes: Record<string, BuiltRouteFiles> = {
    [ROOT_ROUTE_ID]: { preloads: [ROOT_FILE] },
    "/": { preloads: [INBOX_FILE] },
    "/settings": { preloads: settingsPreloads },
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
      [SETTINGS_FILE]: `${SETTINGS_PART}${SETTINGS_READ}`,
    });

    expect(strays).toEqual([]);
  });

  it("names a page that reads its part and no longer loads it", () => {
    const strays = findStrays({ [SETTINGS_FILE]: SETTINGS_READ });

    expect(strays).toEqual([{ ...SETTINGS_STRAY, file: SETTINGS_FILE }]);
  });

  it("passes a file the page imports beside its part", () => {
    const strays = findStrays({
      [SETTINGS_FILE]: `import"./lazy.js";${SETTINGS_PART}`,
      [LAZY_FILE]: SETTINGS_READ,
    });

    expect(strays).toEqual([]);
  });

  it("names a page whose part only arrives with a file loaded on demand", () => {
    const strays = findStrays({
      [SETTINGS_FILE]: `${SETTINGS_READ};const open=()=>import("./lazy.js")`,
      [LAZY_FILE]: SETTINGS_PART,
    });

    expect(strays).toEqual([{ ...SETTINGS_STRAY, file: SETTINGS_FILE }]);
  });

  it("holds a page's error screen to the parts its own file loads", () => {
    const preloads = [SETTINGS_FILE, SETTINGS_ERROR_FILE];
    const strays = findStrays(
      {
        [SETTINGS_FILE]: `${SETTINGS_PART}${SETTINGS_READ}`,
        [SETTINGS_ERROR_FILE]: SETTINGS_READ,
      },
      preloads,
    );

    expect(strays).toEqual([{ ...SETTINGS_STRAY, file: SETTINGS_ERROR_FILE }]);
  });

  it("names a shared file once when two of a page's files import it", () => {
    const preloads = [SETTINGS_FILE, SETTINGS_ERROR_FILE, LAZY_FILE];
    const strays = findStrays(
      {
        [SETTINGS_FILE]: 'import"./lazy.js";',
        [SETTINGS_ERROR_FILE]: 'import"./lazy.js";',
        [LAZY_FILE]: SETTINGS_READ,
      },
      preloads,
    );

    expect(strays).toEqual([{ ...SETTINGS_STRAY, file: LAZY_FILE }]);
  });

  it("names a read of the text only the worker and the docs site render", () => {
    const strays = findStrays({
      [ROOT_FILE]: 't("entryComment.heading")',
      [SETTINGS_FILE]: `${SETTINGS_PART}t(\`docsSite.nav.\${page}\`)`,
    });

    expect(strays).toEqual([
      {
        route: ROOT_ROUTE_ID,
        file: ROOT_FILE,
        key: "entryComment.heading",
        part: undefined,
      },
      {
        route: "/settings",
        file: SETTINGS_FILE,
        key: "docsSite.nav.",
        part: undefined,
      },
    ]);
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
      [INBOX_FILE]: "const open=()=>import(`./lazy.js`)",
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

  it("names a root import that reads a part, also when that page preloads it", () => {
    const preloads = [SETTINGS_FILE, LAZY_FILE];
    const strays = findStrays(
      {
        [ROOT_FILE]: 'import"./lazy.js";',
        [SETTINGS_FILE]: `import"./lazy.js";${SETTINGS_PART}`,
        [LAZY_FILE]: SETTINGS_READ,
      },
      preloads,
    );

    expect(strays).toEqual([
      { ...SETTINGS_STRAY, route: ROOT_ROUTE_ID, file: LAZY_FILE },
    ]);
  });

  it("names a file the root loads on demand that a page preloads too", () => {
    const preloads = [SETTINGS_FILE, LAZY_FILE];
    const strays = findStrays(
      {
        [ROOT_FILE]: "const open=()=>import(`./lazy.js`)",
        [SETTINGS_FILE]: `import"./lazy.js";${SETTINGS_PART}`,
        [LAZY_FILE]: SETTINGS_READ,
      },
      preloads,
    );

    expect(strays).toEqual([
      { ...SETTINGS_STRAY, route: ROOT_ROUTE_ID, file: LAZY_FILE },
    ]);
  });

  it("counts a file for the root when the root imports it", () => {
    const strays = findStrays({
      [ROOT_FILE]: 'import"./lazy.js";const page=()=>import("./settings.js")',
      [LAZY_FILE]: 't("brief.title")',
      [SETTINGS_FILE]: `import"./lazy.js";${SETTINGS_PART}${SETTINGS_READ}`,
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
