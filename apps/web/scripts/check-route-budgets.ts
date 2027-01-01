// Run after the web build: prints what each route's first load weighs as the
// server sends it, and fails when one weighs more than its budget.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { indexStaticFiles } from "../src/server/serve/static-files";
import { findRoutesOverBudget, weighRoutes } from "../src/utils/route-budgets";
import { ROUTE_BUDGETS } from "../src/utils/route-budgets/consts";
import type { BudgetedRouteFiles } from "../src/utils/route-budgets/types";

const DIST_DIR = fileURLToPath(new URL("../dist", import.meta.url));
const SERVER_ASSETS_DIR = join(DIST_DIR, "server", "assets");
const CLIENT_DIR = join(DIST_DIR, "client");
const MANIFEST_FILE_START = "_tanstack-start-manifest";
const BYTES_PER_KB = 1024;

interface BuiltRouteManifest {
  routes: Record<string, BudgetedRouteFiles>;
}

interface ManifestModule {
  tsrStartManifest: () => BuiltRouteManifest;
}

async function readRouteManifest(): Promise<BuiltRouteManifest> {
  const file = readdirSync(SERVER_ASSETS_DIR).find((name) =>
    name.startsWith(MANIFEST_FILE_START),
  );
  if (file === undefined) {
    throw new Error(`No route manifest in ${SERVER_ASSETS_DIR}.`);
  }
  const fileUrl = pathToFileURL(join(SERVER_ASSETS_DIR, file));
  const manifestModule: ManifestModule = await import(fileUrl.href);
  return manifestModule.tsrStartManifest();
}

function formatKb(bytes: number | undefined): string {
  return bytes === undefined ? "none" : (bytes / BYTES_PER_KB).toFixed(1);
}

const manifest = await readRouteManifest();
const files = await indexStaticFiles(CLIENT_DIR);
const weights = weighRoutes(manifest.routes, (file) => {
  const built = files.get(file);
  if (built === undefined) {
    throw new Error(
      `The route manifest lists ${file}, which the build did not write.`,
    );
  }
  return (built.brotli ?? built.body).length;
});

for (const [route, weight] of weights) {
  const budget = ROUTE_BUDGETS[route];
  process.stdout.write(
    `${route}  scripts ${formatKb(weight.scriptBytes)} of ${formatKb(budget?.scriptBytes)} KB  styles ${formatKb(weight.styleBytes)} of ${formatKb(budget?.styleBytes)} KB\n`,
  );
}

const over = findRoutesOverBudget(weights, ROUTE_BUDGETS);
if (over.length > 0) {
  const lines = over.map(
    ({ route, kind, bytes, budgetBytes }) =>
      `  ${route}  ${kind}s weigh ${formatKb(bytes)} KB, budget ${formatKb(budgetBytes)} KB`,
  );
  process.stderr.write(
    `A route's first load is over its budget (src/utils/route-budgets/consts.ts). Find what grew, or raise the line and say why in the pull request:\n${lines.join("\n")}\n`,
  );
  process.exit(1);
}
