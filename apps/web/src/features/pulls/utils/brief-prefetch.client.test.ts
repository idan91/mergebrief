// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildViewerQueryOptions } from "@web/features/account/queries";
import { ViewerStates, type ViewerState } from "@web/features/account/types";
import { stubQueryClient } from "../test-utils";
import { prefetchSupportingReads } from "./brief-prefetch";

const TARGET = {
  repoId: "424242",
  prNumber: 7,
  span: { base: "a".repeat(40), head: "b".repeat(40) },
};
const VIEWER: ViewerState = {
  kind: ViewerStates.SIGNED_IN,
  id: "91",
  avatarUrl: "",
  operator: false,
};

/** Every read but the explanation's fails at once; that one never lands. */
function answerAllButExplanation(input: RequestInfo | URL): Promise<Response> {
  const href = input instanceof Request ? input.url : String(input);
  const { pathname } = new URL(href, "http://localhost");
  return pathname.endsWith("/explanation")
    ? new Promise<Response>(() => undefined)
    : Promise.resolve(new Response("{}", { status: 404 }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(answerAllButExplanation));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the explanation read in the browser", () => {
  it("never holds a navigation", async () => {
    const queryClient = stubQueryClient();
    queryClient.setQueryData(buildViewerQueryOptions().queryKey, VIEWER);
    const settled = vi.fn();

    void prefetchSupportingReads(queryClient, TARGET).then(settled);
    await vi.advanceTimersByTimeAsync(0);

    expect(settled).toHaveBeenCalledOnce();
  });
});
