// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { useEffect, useLayoutEffect } from "react";
import { describe, expect, it } from "vitest";

import { useCommittedRef } from "./useCommittedRef";

describe("useCommittedRef", () => {
  it("holds the first render's value before any commit", () => {
    const { result } = renderHook(() => useCommittedRef("first"));

    expect(result.current.current).toBe("first");
  });

  it("holds the new value once its render commits", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useCommittedRef(value),
      { initialProps: { value: "first" } },
    );

    rerender({ value: "second" });

    expect(result.current.current).toBe("second");
  });

  it("shows a passive effect of the same commit the new value", () => {
    const seen: string[] = [];
    const { rerender } = renderHook(
      ({ value }) => {
        const ref = useCommittedRef(value);
        useEffect(() => {
          seen.push(ref.current);
        });
      },
      { initialProps: { value: "first" } },
    );

    rerender({ value: "second" });

    expect(seen).toEqual(["first", "second"]);
  });

  it("shows a later layout effect of the same commit the new value", () => {
    const seen: string[] = [];
    const { rerender } = renderHook(
      ({ value }) => {
        const ref = useCommittedRef(value);
        useLayoutEffect(() => {
          seen.push(ref.current);
        });
      },
      { initialProps: { value: "first" } },
    );

    rerender({ value: "second" });

    expect(seen).toEqual(["first", "second"]);
  });
});
