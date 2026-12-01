// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useKeyedStore } from "./useKeyedStore";

describe("useKeyedStore", () => {
  it("keeps one store while the key holds", () => {
    const create = vi.fn(() => ({}));
    const { result, rerender } = renderHook(
      ({ storeKey }) => useKeyedStore(storeKey, create),
      { initialProps: { storeKey: "a" } },
    );
    const first = result.current;

    rerender({ storeKey: "a" });

    expect(result.current).toBe(first);
  });

  it("builds a fresh store for a new key", () => {
    const { result, rerender } = renderHook(
      ({ storeKey }) => useKeyedStore(storeKey, () => ({ storeKey })),
      { initialProps: { storeKey: "a" } },
    );
    const first = result.current;

    rerender({ storeKey: "b" });

    expect(result.current).not.toBe(first);
    expect(result.current.storeKey).toBe("b");
  });

  it("starts a returning key over rather than restoring its store", () => {
    const { result, rerender } = renderHook(
      ({ storeKey }) => useKeyedStore(storeKey, () => ({})),
      { initialProps: { storeKey: "a" } },
    );
    const first = result.current;

    rerender({ storeKey: "b" });
    rerender({ storeKey: "a" });

    expect(result.current).not.toBe(first);
  });

  it("tells the factory the mount from a later key", () => {
    const { result, rerender } = renderHook(
      ({ storeKey }) => useKeyedStore(storeKey, (mounting) => ({ mounting })),
      { initialProps: { storeKey: "a" } },
    );
    const mounted = result.current;

    rerender({ storeKey: "b" });

    expect(mounted.mounting).toBe(true);
    expect(result.current.mounting).toBe(false);
  });
});
