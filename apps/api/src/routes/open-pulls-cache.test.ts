import type { OpenPullRequest } from "brief-core/pr-stack";
import { describe, expect, it } from "vitest";
import { INBOX_OPEN_PULLS_CACHE_LIMITS } from "./inbox/consts";
import { createOpenPullsCache, measureOpenPulls } from "./open-pulls-cache";

const EXPIRES_AT = 60_000;
const NOW = 0;

function makeOpenPulls(count: number, title = "Fix it"): OpenPullRequest[] {
  const repo = { owner: "acme", repo: "widgets" };
  return Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    title,
    draft: false,
    headRef: `feature/${index}`,
    baseRef: "main",
    headRepo: repo,
    baseRepo: repo,
  }));
}

describe("measureOpenPulls", () => {
  /** Heap a list held, read off a forced collection with GitHub's own reader. */
  it.each([
    [0, 222],
    [1, 835],
    [5, 2_677],
    [60, 28_536],
    [2_000, 889_011],
  ])("counts %i pulls at no less than the heap they took", (count, heap) => {
    const title = "Перевод Fix the way x001 reads its settings on load";
    const open = makeOpenPulls(count, title).map((pull) => ({
      ...pull,
      headRef: "feature/TEAM-1000/x001-settings-read",
    }));

    expect(measureOpenPulls(open)).toBeGreaterThanOrEqual(heap);
  });

  it("counts every name a pull carries", () => {
    const [pull] = makeOpenPulls(1);
    const renamed = {
      ...pull!,
      headRepo: { owner: "acme-fork", repo: "widgets" },
    };

    const added = measureOpenPulls([renamed]) - measureOpenPulls([pull!]);

    expect(added).toBe(2 * "-fork".length);
  });
});

describe("createOpenPullsCache", () => {
  it("drops the oldest lists once the next one passes the bytes", () => {
    const open = makeOpenPulls(5);
    const cache = createOpenPullsCache({
      maxEntries: 10,
      maxBytes: 2 * measureOpenPulls(open),
    });

    for (const key of ["first", "second", "third"]) {
      cache.set(key, open, EXPIRES_AT, NOW);
    }

    expect(cache.get("first", NOW)).toBeUndefined();
    expect(cache.get("second", NOW)).toBe(open);
    expect(cache.get("third", NOW)).toBe(open);
  });

  it("holds the Inbox's longest lists to its bytes, not its count", () => {
    const cache = createOpenPullsCache(INBOX_OPEN_PULLS_CACHE_LIMITS);
    const open = makeOpenPulls(2_000);
    const keys = Array.from({ length: 500 }, (_, index) => `list-${index}`);

    for (const key of keys) {
      cache.set(key, open, EXPIRES_AT, NOW);
    }
    const held = keys.filter((key) => cache.get(key, NOW) !== undefined);

    const heldBytes = held.length * measureOpenPulls(open);
    const { maxBytes } = INBOX_OPEN_PULLS_CACHE_LIMITS;
    expect(heldBytes).toBeLessThanOrEqual(maxBytes);
    expect(heldBytes + measureOpenPulls(open)).toBeGreaterThan(maxBytes);
  });
});
