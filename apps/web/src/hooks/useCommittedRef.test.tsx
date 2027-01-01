// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { useEffect, useLayoutEffect } from "react";
import { describe, expect, it } from "vitest";

import { useCommittedRef } from "./useCommittedRef";

describe("useCommittedRef", () => {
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
