import { ROOT_ROUTE_ID } from "../built-routes/consts";
import type { RouteBudget } from "./types";

export const BYTES_PER_KB = 1024;

function buildBudget(scriptKb: number, styleKb: number): RouteBudget {
  return {
    scriptBytes: scriptKb * BYTES_PER_KB,
    styleBytes: styleKb * BYTES_PER_KB,
  };
}

/**
 * Each route's first load in KB as the server sends it (brotli), scripts then
 * styles, keyed by route id. A line is what the route weighed when it was set
 * plus 1 percent, rounded up to a whole KB: a change that saves bytes lowers
 * its lines, and one that needs more raises them in the same diff, where a
 * reviewer sees the cost.
 */
export const ROUTE_BUDGETS: Readonly<Record<string, RouteBudget>> = {
  [ROOT_ROUTE_ID]: buildBudget(262, 8),
  "/": buildBudget(311, 21),
  "/settings": buildBudget(361, 27),
  "/sign-in/end": buildBudget(263, 8),
  "/briefs/$briefId": buildBudget(557, 50),
  "/repos/$repoId/pulls/$prNumber": buildBudget(584, 57),
};
