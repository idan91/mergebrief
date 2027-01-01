import { ROOT_ROUTE_ID } from "../built-routes/consts";
import type { BuiltRouteFiles } from "../built-routes/types";
import {
  BudgetedFileKinds,
  type RouteBudget,
  type RouteOverBudget,
  type RouteWeight,
  type SentBytesReader,
} from "./types";

const LINKED_STYLE = /["'`](\/assets\/[^"'`]+\.css)["'`]/g;

/**
 * The stylesheets the scripts' text names by address. A head that links a
 * stylesheet through its address keeps it out of the manifest's lists, and
 * the address in the script is the one trace the build leaves of the link.
 */
export function listLinkedStyles(scriptTexts: readonly string[]): string[] {
  const styles = new Set<string>();
  for (const text of scriptTexts) {
    for (const match of text.matchAll(LINKED_STYLE)) {
      styles.add(match[1] ?? "");
    }
  }
  return [...styles];
}

function sumSentBytes(
  files: readonly string[],
  readSentBytes: SentBytesReader,
): number {
  let total = 0;
  for (const file of new Set(files)) {
    total += readSentBytes(file);
  }
  return total;
}

/**
 * Each route's first load: the root's files, the stylesheets the root links
 * by address, and the route's own, every file counted once.
 */
export function weighRoutes(
  routes: Readonly<Record<string, BuiltRouteFiles>>,
  readSentBytes: SentBytesReader,
  rootLinkedStyles: readonly string[],
): Map<string, RouteWeight> {
  const root = routes[ROOT_ROUTE_ID];
  const weights = new Map<string, RouteWeight>();
  for (const [route, files] of Object.entries(routes)) {
    const scripts = [...(root?.preloads ?? []), ...(files.preloads ?? [])];
    const styles = [
      ...rootLinkedStyles,
      ...(root?.css ?? []),
      ...(files.css ?? []),
    ];
    weights.set(route, {
      scriptBytes: sumSentBytes(scripts, readSentBytes),
      styleBytes: sumSentBytes(styles, readSentBytes),
    });
  }
  return weights;
}

/** Every sum over its budget, and every route no budget names. */
export function findRoutesOverBudget(
  weights: ReadonlyMap<string, RouteWeight>,
  budgets: Readonly<Record<string, RouteBudget>>,
): RouteOverBudget[] {
  const over: RouteOverBudget[] = [];
  for (const [route, weight] of weights) {
    const budget = budgets[route];
    if (budget === undefined) {
      over.push({
        route,
        kind: BudgetedFileKinds.SCRIPT,
        bytes: weight.scriptBytes,
      });
      continue;
    }
    if (weight.scriptBytes > budget.scriptBytes) {
      over.push({
        route,
        kind: BudgetedFileKinds.SCRIPT,
        bytes: weight.scriptBytes,
        budgetBytes: budget.scriptBytes,
      });
    }
    if (weight.styleBytes > budget.styleBytes) {
      over.push({
        route,
        kind: BudgetedFileKinds.STYLE,
        bytes: weight.styleBytes,
        budgetBytes: budget.styleBytes,
      });
    }
  }
  return over;
}
