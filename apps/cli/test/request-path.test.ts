import { ProductQueryIds } from "contract";
import { describe, expect, it } from "vitest";
import { buildRequestPath } from "../src/commands/request-path";

describe("buildRequestPath", () => {
  it("appends the query in order with every value encoded", () => {
    const path = buildRequestPath(
      ProductQueryIds.READ_NARRATIVE,
      { repoId: "424242", prNumber: 7 },
      { prevHead: "a b", head: "c&d" },
    );

    expect(path).toBe(
      "/api/repos/424242/pulls/7/narrative?prevHead=a%20b&head=c%26d",
    );
  });
});
