// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useReviewPosture } from "./useReviewPosture";

describe("useReviewPosture", () => {
  it("refuses a reader rendered outside the provider", () => {
    expect(() => renderHook(() => useReviewPosture())).toThrow(
      "ReviewPostureProvider is missing",
    );
  });
});
