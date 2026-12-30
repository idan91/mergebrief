// @vitest-environment jsdom
import { expect, it } from "vitest";

import { listRouteFiles } from "./route-files";

it("lists none in the browser, which holds no other route's files", async () => {
  expect(await listRouteFiles("/repos/$repoId/pulls/$prNumber")).toEqual([]);
});
