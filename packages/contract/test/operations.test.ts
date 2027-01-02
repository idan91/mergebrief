import { describe, expect, expectTypeOf, it } from "vitest";
import {
  OperationKinds,
  ProductActionIds,
  ProductOperations,
  ProductQueryIds,
  formatProductEndpoint,
  type ProductEndpoint,
  type ProductOperationTable,
  type RouteEndpoint,
} from "../src/index";

describe("operation table", () => {
  it("refuses a query id mapped to an action row at compile time", () => {
    const table = {
      ...ProductOperations,
      // @ts-expect-error a query id takes a query row, never an action row
      [ProductQueryIds.LIST_INBOX]:
        ProductOperations[ProductActionIds.CONFIRM_REVIEW],
    } satisfies ProductOperationTable;
    expect(table[ProductQueryIds.LIST_INBOX].kind).toBe(OperationKinds.ACTION);
  });

  it("types every row's endpoint as a known literal", () => {
    expectTypeOf<"DELETE /api/auth/sessions">().toExtend<ProductEndpoint>();
    expectTypeOf<"GET /api/made-up">().not.toExtend<ProductEndpoint>();
    expectTypeOf<"POST /api/inbox">().not.toExtend<ProductEndpoint>();
    expectTypeOf<ProductEndpoint>().toExtend<RouteEndpoint>();
    expectTypeOf<"get /api/inbox">().not.toExtend<RouteEndpoint>();
  });

  it("formats a row's endpoint as its method and full path", () => {
    expect(formatProductEndpoint(ProductActionIds.REVOKE_SESSIONS)).toBe(
      "DELETE /api/auth/sessions",
    );
    const ids = [
      ...Object.values(ProductQueryIds),
      ...Object.values(ProductActionIds),
    ];
    for (const id of ids) {
      const row = ProductOperations[id];
      expect(formatProductEndpoint(id)).toBe(`${row.method} ${row.path}`);
    }
  });
});
