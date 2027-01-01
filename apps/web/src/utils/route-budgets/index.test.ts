import { describe, expect, it } from "vitest";

import { ROOT_ROUTE_ID } from "../built-routes/consts";
import type { BuiltRouteFiles } from "../built-routes/types";
import { findRoutesOverBudget, weighRoutes } from ".";
import { BudgetedFileKinds } from "./types";

const SENT_BYTES: Readonly<Record<string, number>> = {
  "/assets/root.js": 100,
  "/assets/shared.js": 40,
  "/assets/inbox.js": 30,
  "/assets/root.css": 10,
  "/assets/inbox.css": 5,
};

const ROUTES: Readonly<Record<string, BuiltRouteFiles>> = {
  [ROOT_ROUTE_ID]: {
    preloads: ["/assets/root.js", "/assets/shared.js"],
    css: ["/assets/root.css"],
  },
  "/": {
    preloads: ["/assets/inbox.js", "/assets/shared.js"],
    css: ["/assets/inbox.css"],
  },
  "/plain": {},
};

function readSentBytes(file: string): number {
  const bytes = SENT_BYTES[file];
  if (bytes === undefined) {
    throw new Error(`no such built file ${file}`);
  }
  return bytes;
}

describe("weighRoutes", () => {
  it("adds the root's files to a route's own and counts a shared file once", () => {
    const weights = weighRoutes(ROUTES, readSentBytes);

    expect(weights.get("/")).toEqual({ scriptBytes: 170, styleBytes: 15 });
  });

  it("weighs a route with no files of its own as the root alone", () => {
    const weights = weighRoutes(ROUTES, readSentBytes);

    expect(weights.get(ROOT_ROUTE_ID)).toEqual({
      scriptBytes: 140,
      styleBytes: 10,
    });
    expect(weights.get("/plain")).toEqual({ scriptBytes: 140, styleBytes: 10 });
  });
});

describe("findRoutesOverBudget", () => {
  const weights = new Map([["/", { scriptBytes: 170, styleBytes: 15 }]]);

  it("passes a route that weighs exactly its budget", () => {
    const budgets = { "/": { scriptBytes: 170, styleBytes: 15 } };

    expect(findRoutesOverBudget(weights, budgets)).toEqual([]);
  });

  it("names the sum that went over, with both numbers", () => {
    const budgets = { "/": { scriptBytes: 169, styleBytes: 15 } };

    expect(findRoutesOverBudget(weights, budgets)).toEqual([
      {
        route: "/",
        kind: BudgetedFileKinds.SCRIPT,
        bytes: 170,
        budgetBytes: 169,
      },
    ]);
  });

  it("reports scripts and styles separately when both went over", () => {
    const budgets = { "/": { scriptBytes: 1, styleBytes: 1 } };
    const over = findRoutesOverBudget(weights, budgets);

    expect(over.map(({ kind }) => kind)).toEqual([
      BudgetedFileKinds.SCRIPT,
      BudgetedFileKinds.STYLE,
    ]);
  });

  it("fails a route no budget names, so a new page cannot ship unweighed", () => {
    const [missing] = findRoutesOverBudget(weights, {});

    expect(missing).toEqual({
      route: "/",
      kind: BudgetedFileKinds.SCRIPT,
      bytes: 170,
    });
  });
});
