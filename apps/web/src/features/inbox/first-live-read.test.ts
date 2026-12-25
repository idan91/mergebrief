// @vitest-environment jsdom
import { InboxLiveReads } from "types/inbox";
import { describe, expect, it } from "vitest";

import { readCookieValue } from "@web/utils/preference-cookie";
import { LOADED_RUN_COOKIE } from "./consts";
import {
  readFirstLiveRead,
  readServerRunId,
  recordLoadedRun,
  resolveFirstLiveRead,
} from "./first-live-read";

describe("resolveFirstLiveRead", () => {
  it.each([
    ["the run this browser loaded", "run-1", undefined, "background"],
    ["a plain reload of it", "run-1", "max-age=0", "background"],
    ["a browser that loaded no run", undefined, undefined, "wait"],
    ["a run from before a deploy", "run-0", undefined, "wait"],
    ["a reload past the browser's cache", "run-1", "no-cache", "wait"],
  ])("%s", (_title, loadedRunId, cacheControl, expected) => {
    const resolved = resolveFirstLiveRead({
      loadedRunId,
      runId: "run-1",
      cacheControl,
    });

    expect(resolved).toBe(expected);
  });
});

describe("in the browser", () => {
  it("a navigation asks for stored rows first, and names no run", () => {
    expect(readFirstLiveRead()).toBe(InboxLiveReads.BACKGROUND);
    expect(readServerRunId()).toBeUndefined();
  });

  it("records the run whose scripts it loaded", () => {
    recordLoadedRun("run-1");

    expect(readCookieValue(document.cookie, LOADED_RUN_COOKIE)).toBe("run-1");
  });
});
