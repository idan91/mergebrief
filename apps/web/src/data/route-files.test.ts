// The node environment gets the server branch, `route-files.client.test.ts`
// the browser's; `ssrWarnSink.test.ts` says why.
import { createServerEntry } from "@tanstack/react-start/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { listRouteFiles } from "./route-files";

const ROUTE_ID = "/repos/$repoId/pulls/$prNumber";

const { getRouterInstance } = vi.hoisted(() => ({
  getRouterInstance: vi.fn(),
}));

vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getRouterInstance,
}));

async function listDuringRender(headers: HeadersInit = {}): Promise<unknown> {
  const { fetch: render } = createServerEntry({
    fetch: async () => Response.json(await listRouteFiles(ROUTE_ID)),
  });
  const request = new Request("http://localhost/", { headers });
  const response = await render(request, {});
  return response.json();
}

beforeEach(() => {
  getRouterInstance.mockResolvedValue({
    ssr: {
      manifest: {
        routes: {
          "/": { preloads: ["/assets/home.js"] },
          [ROUTE_ID]: {
            css: ["/assets/a.css", { href: "/assets/b.css" }],
            preloads: ["/assets/brief.js"],
          },
        },
      },
    },
  });
});

describe("listRouteFiles on the server", () => {
  it("lists the asked route's styles and scripts alone", async () => {
    expect(await listDuringRender()).toEqual([
      "/assets/a.css",
      "/assets/b.css",
      "/assets/brief.js",
    ]);
  });

  it("lists none to a browser that asks to save data", async () => {
    expect(await listDuringRender({ "save-data": "on" })).toEqual([]);
  });

  it("lists none for a route the manifest does not hold", async () => {
    getRouterInstance.mockResolvedValue({ ssr: { manifest: undefined } });

    expect(await listDuringRender()).toEqual([]);
  });
});
