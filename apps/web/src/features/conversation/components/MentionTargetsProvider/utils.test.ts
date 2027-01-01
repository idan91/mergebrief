import { afterEach, describe, expect, it, vi } from "vitest";

import {
  addShownTargets,
  createMentionTargetBatcher,
  createShownMentionTargets,
  MAX_LOOKED_UP_TARGETS,
  MENTION_LOOKUP_WAIT_MS,
} from "./utils";

describe("addShownTargets", () => {
  it("adds to the repo's set and starts over for another repo", () => {
    const first = addShownTargets(
      createShownMentionTargets("1"),
      "1",
      new Set(["cara"]),
    );
    const moved = addShownTargets(first, "2", new Set(["dan"]));

    expect([...first.targets]).toEqual(["cara"]);
    expect(moved).toEqual({ repoId: "2", targets: new Set(["dan"]) });
  });

  it("keeps the same set when a lookup found nothing new", () => {
    const shown = createShownMentionTargets("1");

    expect(addShownTargets(shown, "1", new Set())).toBe(shown);
  });
});

describe("createMentionTargetBatcher", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function makeCountingBatcher() {
    let inFlight = 0;
    let mostInFlight = 0;
    const asked: string[] = [];
    const batcher = createMentionTargetBatcher({
      resolve: async (targets) => {
        inFlight += 1;
        mostInFlight = Math.max(mostInFlight, inFlight);
        asked.push(...targets);
        await Promise.resolve();
        inFlight -= 1;
        return { users: [], teams: [] };
      },
      onFound: vi.fn(),
      onFailed: vi.fn(),
    });
    return { batcher, asked, readMostInFlight: () => mostInFlight };
  }

  it("asks about at most the page's target cap, one call at a time", async () => {
    vi.useFakeTimers();
    const { batcher, asked, readMostInFlight } = makeCountingBatcher();

    for (let index = 0; index <= MAX_LOOKED_UP_TARGETS; index += 1) {
      batcher.request(`user${String(index)}`);
    }
    await vi.advanceTimersByTimeAsync(MENTION_LOOKUP_WAIT_MS);

    expect(asked).toHaveLength(MAX_LOOKED_UP_TARGETS);
    expect(readMostInFlight()).toBe(1);
  });
});
