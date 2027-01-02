import { describe, expect, it } from "vitest";

import { parseStoryCardTrack } from "./story-card-track-storage";

describe("parseStoryCardTrack", () => {
  it("reads a positive integer", () => {
    expect(parseStoryCardTrack("512")).toBe(512);
  });

  it.each([
    ["nothing stored", undefined],
    ["an empty value", ""],
    ["text", "wide"],
    ["a negative number", "-40"],
    ["a fraction", "412.5"],
  ])("reads nothing on %s", (_case, stored) => {
    expect(parseStoryCardTrack(stored)).toBeUndefined();
  });
});
