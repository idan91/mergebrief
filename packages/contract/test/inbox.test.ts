import { describe, expect, it } from "vitest";
import { InboxQueryBounds } from "../src";

const MAX_INT4 = 2_147_483_647;

describe("InboxQueryBounds", () => {
  it("keeps the last page's offset inside Postgres's int4", () => {
    const { MAX_PAGE, PAGE_SIZE } = InboxQueryBounds;

    expect(MAX_PAGE).toBe(Math.floor(MAX_INT4 / PAGE_SIZE));
  });
});
