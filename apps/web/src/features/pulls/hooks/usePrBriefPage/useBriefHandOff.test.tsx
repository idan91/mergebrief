// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { briefFixture } from "@web/features/brief/test-utils";
import { stubQueryClient } from "../../test-utils";
import { SUPPORTING_READS_CAP_MS } from "../../utils/brief-prefetch";
import type { BriefRouteState } from "../../utils/briefRouteState";
import type { BriefHandOffInput, WaitingRouteState } from "./types";
import { useBriefHandOff } from "./useBriefHandOff";

const PAGE = { repoId: "424242", prNumber: 7 };
const SPAN = { base: "base-1", head: "head-1" };
const BRIEF_PATH = `/api/repos/${PAGE.repoId}/pulls/${String(PAGE.prNumber)}/brief`;

const WAITING: WaitingRouteState = {
  kind: "waiting",
  status: "running",
  phase: "generating",
  span: SPAN,
  waitReason: undefined,
  parts: undefined,
  startedAt: undefined,
};
const FINISHED: BriefRouteState = { kind: "render", span: SPAN };

function renderHandOff(initial: BriefHandOffInput) {
  const queryClient = stubQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook((input: BriefHandOffInput) => useBriefHandOff(input), {
    initialProps: initial,
    wrapper,
  });
}

function readPathname(input: RequestInfo | URL): string {
  const href = input instanceof Request ? input.url : String(input);
  return new URL(href, "http://localhost").pathname;
}

/** The brief read lands at once; the session and the card sizes never do. */
function answerBriefAlone(input: RequestInfo | URL): Promise<Response> {
  if (readPathname(input) === BRIEF_PATH) {
    return Promise.resolve(
      new Response(JSON.stringify(briefFixture), { status: 200 }),
    );
  }
  return new Promise<Response>(() => undefined);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(answerBriefAlone));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useBriefHandOff", () => {
  it("shows the wait while its finished brief's reads run", async () => {
    const { result, rerender } = renderHandOff({ ...PAGE, state: WAITING });

    rerender({ ...PAGE, state: FINISHED });
    await act(() => vi.advanceTimersByTimeAsync(SUPPORTING_READS_CAP_MS / 2));

    expect(result.current).toBe(WAITING);
  });

  it("shows the Brief once its session has run past the cap", async () => {
    const { result, rerender } = renderHandOff({ ...PAGE, state: WAITING });

    rerender({ ...PAGE, state: FINISHED });
    await act(() => vi.advanceTimersByTimeAsync(SUPPORTING_READS_CAP_MS * 2));

    expect(result.current).toBe(FINISHED);
  });

  it("shows another pull request's Brief at once", () => {
    const { result, rerender } = renderHandOff({ ...PAGE, state: WAITING });

    rerender({ ...PAGE, prNumber: 8, state: FINISHED });

    expect(result.current).toBe(FINISHED);
  });

  it("shows a Brief the page opens on at once", () => {
    const { result } = renderHandOff({ ...PAGE, state: FINISHED });

    expect(result.current).toBe(FINISHED);
  });
});
