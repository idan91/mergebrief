import type { HeldOpenPulls } from "github";
import { describe, expect, it } from "vitest";
import {
  createHeldOpenPullsCache,
  measureHeldOpenPulls,
} from "./held-open-pulls";

const REPO = { owner: "octo", repo: "hello" };
const ROOMY = 1_000_000;

function makeHeld(titles: readonly string[]): HeldOpenPulls {
  const open = titles.map((title, index) => ({
    number: index + 1,
    title,
    draft: false,
    headRef: "head",
    baseRef: "main",
    headRepo: REPO,
    baseRepo: REPO,
  }));
  return { pages: [{ etag: 'W/"tag"', mayHaveNext: false, open }] };
}

describe("measureHeldOpenPulls", () => {
  it("grows with the pull requests held and with their text", () => {
    const one = measureHeldOpenPulls(makeHeld(["title"]));

    expect(measureHeldOpenPulls(makeHeld(["title", "title"]))).toBe(2 * one);
    expect(measureHeldOpenPulls(makeHeld(["title".repeat(2)]))).toBe(one + 5);
    expect(measureHeldOpenPulls({ pages: [] })).toBe(0);
  });
});

describe("createHeldOpenPullsCache", () => {
  it("drops the list held longest to stay inside its bytes", () => {
    const held = makeHeld(["title"]);
    const bytes = measureHeldOpenPulls(held);
    const cache = createHeldOpenPullsCache({
      maxBytes: 2 * bytes,
      maxEntries: 10,
    });

    for (const key of ["a", "b", "c"]) {
      cache.set(key, held, ROOMY, 0);
    }

    expect(cache.get("a", 0)).toBeUndefined();
    expect(cache.get("b", 0)).toBe(held);
    expect(cache.get("c", 0)).toBe(held);
  });

  it("holds no list larger than all of its bytes", () => {
    const held = makeHeld(["title"]);
    const cache = createHeldOpenPullsCache({
      maxBytes: measureHeldOpenPulls(held) - 1,
      maxEntries: 10,
    });

    cache.set("a", held, ROOMY, 0);

    expect(cache.get("a", 0)).toBeUndefined();
  });
});
