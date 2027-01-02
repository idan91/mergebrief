import { describe, expect, it } from "vitest";

import { parseBuiltRouteManifest } from ".";
import { ROOT_ROUTE_ID } from "./consts";

const ROOT_FILES = { preloads: ["/assets/root.js"], css: ["/assets/root.css"] };

describe("parseBuiltRouteManifest", () => {
  it("reads a file listed as a link by the link's address", () => {
    const manifest = parseBuiltRouteManifest({
      routes: {
        [ROOT_ROUTE_ID]: ROOT_FILES,
        "/settings": {
          filePath: "/src/routes/settings.tsx",
          preloads: [{ href: "/assets/settings.js", crossOrigin: "anonymous" }],
          css: [{ href: "/assets/settings.css" }],
        },
      },
    });

    expect(manifest.routes["/settings"]).toEqual({
      preloads: ["/assets/settings.js"],
      css: ["/assets/settings.css"],
    });
  });

  it("passes a page that lists no file of its own", () => {
    const manifest = parseBuiltRouteManifest({
      routes: { [ROOT_ROUTE_ID]: ROOT_FILES, "/sign-in/end": {} },
    });

    expect(manifest.routes["/sign-in/end"]).toEqual({});
  });

  it("refuses a manifest whose root route lists no file", () => {
    const routes = { [ROOT_ROUTE_ID]: { css: ["/assets/root.css"] } };

    expect(() => parseBuiltRouteManifest({ routes })).toThrow(
      "The route manifest lists no file for the root route.",
    );
  });

  it("refuses a list the build wrote in another shape", () => {
    const routes = { [ROOT_ROUTE_ID]: { preloads: "/assets/root.js" } };

    expect(() => parseBuiltRouteManifest({ routes })).toThrow(
      /expected array, received string/,
    );
    expect(() => parseBuiltRouteManifest({})).toThrow(
      /expected record, received undefined/,
    );
  });
});
