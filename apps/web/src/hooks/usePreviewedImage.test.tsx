// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { usePreviewedImage } from "./usePreviewedImage";

const ORIGINAL = "/api/attachments/one";
const PREVIEW = `${ORIGINAL}?thumbnail=inline`;

describe("usePreviewedImage", () => {
  it("falls back to the original once and fails only when that fails", () => {
    const { result } = renderHook(() => usePreviewedImage(ORIGINAL, PREVIEW));
    expect(result.current).toMatchObject({
      shownSource: PREVIEW,
      failed: false,
    });

    act(() => {
      result.current.markFailed();
    });
    expect(result.current).toMatchObject({
      shownSource: ORIGINAL,
      failed: false,
    });

    act(() => {
      result.current.markFailed();
    });
    expect(result.current).toMatchObject({
      shownSource: ORIGINAL,
      failed: true,
    });
  });

  it("shows the original when there is no preview", () => {
    const { result } = renderHook(() => usePreviewedImage(ORIGINAL, undefined));

    expect(result.current.shownSource).toBe(ORIGINAL);
    act(() => {
      result.current.markFailed();
    });
    expect(result.current.failed).toBe(true);
  });
});
