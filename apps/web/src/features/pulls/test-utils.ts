import { QueryClient } from "@tanstack/react-query";
import type { MockedFunction } from "vitest";

import { makeDeferred } from "@web/test/deferred";
import type { apiFetch } from "../../data/apiFetch";
import type { PrSummary } from "./types";

/** Answers the mocked `apiFetch` with `status`, and a refusal body naming `code` when one is given. */
export function answerApiFetch(
  apiFetchMock: MockedFunction<typeof apiFetch>,
  status: number,
  code?: string,
): void {
  const body =
    code === undefined ? null : JSON.stringify({ error: "refused", code });
  apiFetchMock.mockResolvedValue(new Response(body, { status }));
}

/** A query client that fails a query at once instead of retrying it. */
export function stubQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

/** One read the test answers when it chooses to. */
export interface HeldRead {
  reply: Promise<Response>;
  answer: (response: Response) => void;
}

export function holdRead(): HeldRead {
  const { promise: reply, resolve: answer } = makeDeferred<Response>();
  return { reply, answer };
}

/** An open pull request with no brief and no known commits; a test names those itself. */
export function makePrSummary(overrides: Partial<PrSummary>): PrSummary {
  return {
    repoId: "424242",
    repoSlug: "octo/hello",
    prNumber: 7,
    title: "t",
    state: "open",
    briefAvailable: false,
    headBriefStored: false,
    draft: false,
    viewerIsAuthor: false,
    viewerCanResolve: false,
    viewerCanPush: false,
    generateEveryPush: false,
    appInstalled: true,
    behind: false,
    updatedAt: "2026-07-06T12:00:00.000Z",
    ...overrides,
  };
}
