// Run after the web build: prints what each route's first load weighs as the
// server sends it, and fails when one weighs more than its budget.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { BUILD_BROTLI_QUALITY } from "../src/server/serve/consts";
import { indexStaticFiles } from "../src/server/serve/static-files";
import { readBuiltRouteManifest } from "../src/utils/built-routes";
import { ROOT_ROUTE_ID } from "../src/utils/built-routes/consts";
import {
  findRoutesOverBudget,
  listLinkedStyles,
  weighRoutes,
} from "../src/utils/route-budgets";
import { BYTES_PER_KB, ROUTE_BUDGETS } from "../src/utils/route-budgets/consts";

const DIST_DIR = fileURLToPath(new URL("../dist", import.meta.url));
const CLIENT_DIR = join(DIST_DIR, "client");

function formatKb(bytes: number | undefined): string {
  if (bytes === undefined) {
    return "none";
  }
  const kilobytes = bytes / BYTES_PER_KB;
  return kilobytes.toFixed(1);
}

function readClientFile(file: string): string {
  return readFileSync(join(CLIENT_DIR, file), "utf8");
}

const manifest = await readBuiltRouteManifest(DIST_DIR);
const rootScripts = manifest.routes[ROOT_ROUTE_ID]?.preloads ?? [];
const rootScriptTexts = rootScripts.map((file) => readClientFile(file));
// The root head links the global stylesheet by address, so no manifest list
// names it.
const rootLinkedStyles = listLinkedStyles(rootScriptTexts);
if (rootLinkedStyles.length === 0) {
  throw new Error(
    "The root's scripts name no stylesheet by address, so the global stylesheet would go unweighed.",
  );
}
// The build's setting, so a run that finds no encodings from the build
// weighs the same bytes the build would have written.
const files = await indexStaticFiles(CLIENT_DIR, BUILD_BROTLI_QUALITY);
const weights = weighRoutes(
  manifest.routes,
  (file) => {
    const built = files.get(file);
    if (built === undefined) {
      throw new Error(
        `The route manifest lists ${file}, which the build did not write.`,
      );
    }
    return (built.brotli ?? built).body.length;
  },
  rootLinkedStyles,
);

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
