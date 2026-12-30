import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as ApiFetchModule from "../../../data/apiFetch";

vi.mock("../../../data/apiFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiFetchModule>();
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../../data/apiFetch";
import { buildExplanationQueryOptions } from "@web/features/brief";
import { makeExplanationResult } from "@web/features/brief/test-utils";
import { buildViewerQueryOptions } from "@web/features/account/queries";
import { ViewerStates, type ViewerState } from "@web/features/account/types";
import { stubQueryClient } from "../test-utils";
import {
  EXPLANATION_READ_CAP_MS,
  prefetchSupportingReads,
} from "./brief-prefetch";

const TARGET = {
  repoId: "424242",
  prNumber: 7,
  span: { base: "a".repeat(40), head: "b".repeat(40) },
};
const VIEWER_ID = "91";
const VIEWER: ViewerState = {
  kind: ViewerStates.SIGNED_IN,
  id: VIEWER_ID,
  avatarUrl: "",
  operator: false,
};
const VIEW = { state: "ordinary-only", enabled: true, canRequest: true };
const { queryKey } = buildExplanationQueryOptions({
  repoId: TARGET.repoId,
  prNumber: TARGET.prNumber,
  ...TARGET.span,
  viewerId: VIEWER_ID,
});

function answerAfter(delayMs: number, status = 200): Promise<Response> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(new Response(JSON.stringify(VIEW), { status }));
    }, delayMs);
  });
}

/** Every read but the explanation's fails at once. */
function stubExplanationRead(read: () => Promise<Response>) {
  vi.mocked(apiFetch).mockImplementation((path) => {
    const { pathname } = new URL(path, "http://localhost");
    return pathname.endsWith("/explanation")
      ? read()
      : Promise.resolve(new Response("{}", { status: 404 }));
  });
}

function startPrefetch() {
  const queryClient = stubQueryClient();
  queryClient.setQueryData(buildViewerQueryOptions().queryKey, VIEWER);
  const settled = vi.fn();
  void prefetchSupportingReads(queryClient, TARGET).then(settled);
  return { queryClient, settled };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(apiFetch).mockReset();
});

describe("the explanation read in the server render", () => {
  it("holds the page until the explanation has landed", async () => {
    stubExplanationRead(() => answerAfter(EXPLANATION_READ_CAP_MS / 2));
    const { queryClient, settled } = startPrefetch();

    await vi.advanceTimersByTimeAsync(EXPLANATION_READ_CAP_MS / 4);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(EXPLANATION_READ_CAP_MS / 4);

    expect(settled).toHaveBeenCalledOnce();
    expect(queryClient.getQueryData(queryKey)).toMatchObject(VIEW);
  });

  it("leaves a read past its limit to the browser", async () => {
    stubExplanationRead(() => answerAfter(EXPLANATION_READ_CAP_MS * 2));
    const { queryClient, settled } = startPrefetch();

    await vi.advanceTimersByTimeAsync(EXPLANATION_READ_CAP_MS);
    expect(settled).toHaveBeenCalledOnce();
    expect(queryClient.getQueryState(queryKey)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(EXPLANATION_READ_CAP_MS * 2);

    expect(queryClient.getQueryState(queryKey)).toBeUndefined();
  });

  it("brings an outdated explanation's text in its one read", async () => {
    const outdatedResult = {
      ...makeExplanationResult(TARGET.span, "2026-12-20T12:00:00.000Z"),
      current: false,
    };
    const outdated = { ...VIEW, state: "historical", outdatedResult };
    const read = vi.fn(async () => Response.json(outdated));
    stubExplanationRead(read);
    const { queryClient } = startPrefetch();

    await vi.advanceTimersByTimeAsync(EXPLANATION_READ_CAP_MS);

    expect(queryClient.getQueryData(queryKey)).toEqual(outdated);
    const reads = vi
      .mocked(apiFetch)
      .mock.calls.filter(([path]) => path.includes("/explanation"));
    expect(reads).toHaveLength(1);
  });

  it("leaves a failed read to the browser", async () => {
    stubExplanationRead(() => answerAfter(0, 500));
    const { queryClient, settled } = startPrefetch();

    await vi.advanceTimersByTimeAsync(0);

    expect(settled).toHaveBeenCalledOnce();
    expect(queryClient.getQueryState(queryKey)).toBeUndefined();
  });
});
