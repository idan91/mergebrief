import { createHeldOpenPulls, type HeldOpenPulls } from "github";
import { describe, expect, it, vi } from "vitest";
import { testLogger } from "../../../../../../test/logging";
import {
  createHeldOpenPullsStore,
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
  return {
    ...createHeldOpenPulls(),
    pages: [{ etag: 'W/"tag"', mayHaveNext: false, open }],
  };
}

describe("measureHeldOpenPulls", () => {
  it("grows with the pull requests held and with their text", () => {
    const one = measureHeldOpenPulls(makeHeld(["title"]));

    expect(measureHeldOpenPulls(makeHeld(["title", "title"]))).toBe(2 * one);
    expect(measureHeldOpenPulls(makeHeld(["title".repeat(2)]))).toBe(one + 5);
    expect(measureHeldOpenPulls(createHeldOpenPulls())).toBe(0);
  });
});

describe("createHeldOpenPullsStore", () => {
  const TTL_MS = 1_000;

  it("drops the list held longest to stay inside its bytes", () => {
    const held = makeHeld(["title"]);
    const bytes = measureHeldOpenPulls(held);
    const store = createHeldOpenPullsStore({
      maxBytes: 2 * bytes,
      maxEntries: 10,
      ttlMs: TTL_MS,
    });

    for (const key of ["a", "b", "c"]) {
      store.keep(key, held, 0, testLogger());
    }

    expect(store.take("a", 0)).toEqual(createHeldOpenPulls());
    expect(store.take("b", 0)).toBe(held);
    expect(store.take("c", 0)).toBe(held);
    expect(store.take("c", TTL_MS)).toEqual(createHeldOpenPulls());
  });

  it("holds no list larger than all of its bytes", () => {
    const held = makeHeld(["title"]);
    const store = createHeldOpenPullsStore({
      maxBytes: measureHeldOpenPulls(held) - 1,
      maxEntries: 10,
      ttlMs: TTL_MS,
    });

    store.keep("a", held, 0, testLogger());

    expect(store.take("a", 0)).toEqual(createHeldOpenPulls());
  });

  it("holds nothing for anyone once a tag proved false", () => {
    const log = { ...testLogger(), warn: vi.fn() };
    const store = createHeldOpenPullsStore({
      maxBytes: ROOMY,
      maxEntries: 10,
      ttlMs: TTL_MS,
    });
    const falseHeld = { ...makeHeld(["title"]), hasFalseTag: true };

    store.keep("a", makeHeld(["title"]), 0, log);
    store.keep("b", falseHeld, 0, log);
    store.keep("c", falseHeld, 0, log);

    expect(store.take("a", 0)).toBeUndefined();
    expect(store.take("b", 0)).toBeUndefined();
    expect(log.warn).toHaveBeenCalledTimes(1);
  });
});
