// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useOpenCount } from "./useOpenCount";

describe("useOpenCount", () => {
  it("counts each opening, not each render or closing", () => {
    const view = renderHook(({ open }) => useOpenCount(open), {
      initialProps: { open: false },
    });
    expect(view.result.current).toBe(0);

    view.rerender({ open: true });
    view.rerender({ open: true });
    expect(view.result.current).toBe(1);

    view.rerender({ open: false });
    expect(view.result.current).toBe(1);
    view.rerender({ open: true });
    expect(view.result.current).toBe(2);
  });

  it("counts a dialog that mounts open as opened once", () => {
    const view = renderHook(() => useOpenCount(true));

    expect(view.result.current).toBe(1);
  });
});
