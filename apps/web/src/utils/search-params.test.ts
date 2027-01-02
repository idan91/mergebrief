import { describe, expect, it } from "vitest";

import { parseRouteSearch } from "./search-params";

describe("parseRouteSearch", () => {
  it.each(["007", "1e5", "3000300030003000300030003000"])(
    "keeps the search text %s as it was typed",
    (text) => {
      expect(parseRouteSearch(`?q=${text}`)).toEqual({ q: text });
    },
  );

  it("still reads exact numbers, booleans and quoted strings as JSON", () => {
    expect(parseRouteSearch("?rev=2&thread=17&open=true&q=%2212%22")).toEqual({
      rev: 2,
      thread: 17,
      open: true,
      q: "12",
    });
  });
});
