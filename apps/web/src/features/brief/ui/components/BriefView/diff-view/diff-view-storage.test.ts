// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { DiffViews } from "@web/components/DiffRows/types";
import { DIFF_VIEW_COOKIE } from "./consts";
import { parseDiffView, readDiffView } from "./diff-view-storage";

function clearCookie(): void {
  document.cookie = `${DIFF_VIEW_COOKIE}=; Path=/; Max-Age=0`;
}

afterEach(() => {
  clearCookie();
});

describe("parseDiffView", () => {
  it("defaults to unified when nothing is stored", () => {
    expect(parseDiffView(undefined)).toBe(DiffViews.UNIFIED);
  });

  it("defaults on a view this build no longer ships", () => {
    expect(parseDiffView("inline")).toBe(DiffViews.UNIFIED);
  });
});

describe("readDiffView", () => {
  it("reads the view from the document's cookie", () => {
    document.cookie = `${DIFF_VIEW_COOKIE}=split; Path=/`;
    expect(readDiffView()).toBe(DiffViews.SPLIT);
  });
});
