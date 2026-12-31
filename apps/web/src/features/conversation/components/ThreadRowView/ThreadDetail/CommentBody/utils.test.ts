import { describe, expect, it } from "vitest";

import { deriveCommentBodyState } from "./utils";

describe("deriveCommentBodyState", () => {
  it("keeps a comment that fits whole, expanded or not", () => {
    expect(deriveCommentBodyState(false, false)).toBe("whole");
    expect(deriveCommentBodyState(false, true)).toBe("whole");
  });
});
