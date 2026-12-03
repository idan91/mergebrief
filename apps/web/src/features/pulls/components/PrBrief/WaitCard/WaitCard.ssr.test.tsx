// No jsdom: renders the way the server does, reading the request's cookie.
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DiffViews } from "@web/components/DiffRows/types";
import { makeFileDiff } from "./changed-files/test-utils";
import { makeWaitPage } from "./test-utils";

const STORED = "stored";
const requestCookies = vi.hoisted(() => new Map<string, string>());

// Whatever cookie the page asks for answers with the stored view.
vi.mock("@tanstack/react-start/server", () => ({
  getCookie: () => requestCookies.get("stored"),
}));

const DIFF = makeFileDiff("src/app.ts", { added: 1, removed: 1 });

function readTableViews(html: string): string[] {
  return Array.from(
    html.matchAll(/<table[^>]*data-view="([a-z]+)"/g),
    (match) => match[1] ?? "",
  );
}

afterEach(() => {
  requestCookies.clear();
});

describe("the server render of the wait page's diff", () => {
  it("pairs the sides when the request's cookie stores the split view", () => {
    requestCookies.set(STORED, DiffViews.SPLIT);

    const html = renderToString(makeWaitPage(DIFF));

    expect(readTableViews(html)).toEqual([DiffViews.SPLIT]);
  });

  it("draws unified when the request carries no cookie", () => {
    const html = renderToString(makeWaitPage(DIFF));

    expect(readTableViews(html)).toEqual([DiffViews.UNIFIED]);
  });
});
