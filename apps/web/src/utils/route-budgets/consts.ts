import type { RouteBudget } from "./types";

export const ROOT_ROUTE_ID = "__root__";

const BYTES_PER_KB = 1024;

function buildBudget(scriptKb: number, styleKb: number): RouteBudget {
  return {
    scriptBytes: scriptKb * BYTES_PER_KB,
    styleBytes: styleKb * BYTES_PER_KB,
  };
}

/**
 * Each route's first load in KB as the server sends it (brotli), scripts then
 * styles, keyed by route id. A line sits just above what the route weighs
 * today: a change that saves bytes lowers its lines, and one that needs more
 * raises them in the same diff, where a reviewer sees the cost.
 */
export const ROUTE_BUDGETS: Readonly<Record<string, RouteBudget>> = {
  [ROOT_ROUTE_ID]: buildBudget(308, 8),
  "/": buildBudget(360, 22),
  "/settings": buildBudget(402, 28),
  "/sign-in/end": buildBudget(310, 9),
  "/briefs/$briefId": buildBudget(608, 53),
  "/repos/$repoId/pulls/$prNumber": buildBudget(637, 60),
};
