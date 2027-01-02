import { describe, expect, it } from "vitest";

import { ROOT_ROUTE_ID } from "../built-routes/consts";
import type { BuiltRouteFiles } from "../built-routes/types";
import { findRoutesOverBudget, listLinkedStyles, weighRoutes } from ".";
import { BudgetedFileKinds } from "./types";

const SENT_BYTES: Readonly<Record<string, number>> = {
  "/assets/root.js": 100,
  "/assets/shared.js": 40,
  "/assets/inbox.js": 30,
  "/assets/root.css": 10,
  "/assets/inbox.css": 5,
  "/assets/app.css": 20,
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
    const weights = weighRoutes(ROUTES, readSentBytes, []);

    expect(weights.get("/")).toEqual({ scriptBytes: 170, styleBytes: 15 });
  });

  it("weighs a route with no files of its own as the root alone", () => {
    const weights = weighRoutes(ROUTES, readSentBytes, []);

    expect(weights.get(ROOT_ROUTE_ID)).toEqual({
      scriptBytes: 140,
      styleBytes: 10,
    });
    expect(weights.get("/plain")).toEqual({ scriptBytes: 140, styleBytes: 10 });
  });

  it("adds a stylesheet the root links by address to every route's styles", () => {
    const weights = weighRoutes(ROUTES, readSentBytes, ["/assets/app.css"]);

    expect(weights.get(ROOT_ROUTE_ID)?.styleBytes).toBe(30);
    expect(weights.get("/")?.styleBytes).toBe(35);
    expect(weights.get("/plain")?.styleBytes).toBe(30);
  });

  it("counts a linked stylesheet once when the manifest lists it too", () => {
    const weights = weighRoutes(ROUTES, readSentBytes, ["/assets/root.css"]);

    expect(weights.get("/")?.styleBytes).toBe(15);
  });
});

describe("listLinkedStyles", () => {
  it("names a stylesheet the scripts link by address, once", () => {
    const rootScript =
      'const styles=`/assets/app.css`,lazy=["assets/lazy.css"]';
    const sharedScript = 'const again="/assets/app.css"';

    expect(listLinkedStyles([rootScript, sharedScript])).toEqual([
      "/assets/app.css",
    ]);
  });

  it("names none for scripts that link no stylesheet by address", () => {
    const script = 'import"./shared.js";const lazy=["assets/lazy.css"]';

    expect(listLinkedStyles([script])).toEqual([]);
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
