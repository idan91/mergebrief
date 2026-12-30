import { createIsomorphicFn, getRouterInstance } from "@tanstack/react-start";

import type { FileRoutesById } from "../routeTree.gen";

const SAVE_DATA_HEADER = "save-data";

/**
 * The built scripts and styles a route needs. Only a server render knows them:
 * the browser's manifest holds the current route alone. A reader whose browser
 * asks to save data gets none, so nothing is downloaded ahead of need.
 */
export const listRouteFiles = createIsomorphicFn()
  .client(
    async (_routeId: keyof FileRoutesById): Promise<readonly string[]> => [],
  )
  .server(async (routeId: keyof FileRoutesById): Promise<readonly string[]> => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    if (getRequestHeader(SAVE_DATA_HEADER) === "on") {
      return [];
    }

    const router = await getRouterInstance();
    const files = router.ssr?.manifest?.routes[routeId];
    const links = [...(files?.css ?? []), ...(files?.preloads ?? [])];
    return links.map((link) => (typeof link === "string" ? link : link.href));
  });
