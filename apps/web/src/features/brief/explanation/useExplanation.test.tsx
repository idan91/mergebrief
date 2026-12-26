// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { ApiErrorCodes, ExplanationViewStates } from "contract";
import type { ReactNode } from "react";
import { HttpStatuses } from "types/http";
import { afterEach, expect, it, vi } from "vitest";

import { ApiError } from "@web/data/apiFetch";
import { makeExplanationResult } from "../test-utils/fixtures";
import { buildExplanationKey } from "./queries";
import {
  ExplanationStates,
  type ExplanationScope,
  type ExplanationView,
} from "./types";
import { useExplanation } from "./useExplanation";

const SCOPE: ExplanationScope = {
  repoId: "7",
  prNumber: 23,
  base: "a".repeat(40),
  head: "b".repeat(40),
  viewerId: "8",
};
const OFFERED: ExplanationView = {
  state: ExplanationViewStates.ORDINARY_ONLY,
  enabled: true,
  canRequest: true,
};
const CURRENT: ExplanationView = {
  ...OFFERED,
  state: ExplanationViewStates.CURRENT,
  result: makeExplanationResult(SCOPE, "2026-12-20T12:00:00.000Z"),
};

function renderExplanation(
  scope: ExplanationScope | undefined,
  cached: ExplanationView,
) {
  const client = new QueryClient();
  client.setQueryData(buildExplanationKey(SCOPE), cached);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, rerender } = renderHook(useExplanation, {
    wrapper,
    initialProps: scope,
  });
  return { client, result, rerender };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it("reads a prefetched answer on the very first render", () => {
  const { result } = renderExplanation(SCOPE, CURRENT);
  expect(result.current).toBe(ExplanationStates.CURRENT);
});

it("follows the cached answer and sends no request", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const { client, result } = renderExplanation(SCOPE, OFFERED);
  expect(result.current).toBe(ExplanationStates.NONE);

  act(() => {
    client.setQueryData(buildExplanationKey(SCOPE), CURRENT);
  });
  await waitFor(() => expect(result.current).toBe(ExplanationStates.CURRENT));
  expect(fetch).not.toHaveBeenCalled();
});

it("reads nothing for a newer head and turns off without a scope", () => {
  const { result, rerender } = renderExplanation(SCOPE, CURRENT);

  rerender({ ...SCOPE, head: "c".repeat(40) });
  expect(result.current).toBe(ExplanationStates.NONE);
  rerender(undefined);
  expect(result.current).toBe(ExplanationStates.OFF);
});

it("turns off when the reader loses access", async () => {
  const { client, result } = renderExplanation(SCOPE, CURRENT);
  const denied = new ApiError(
    ApiErrorCodes.FORBIDDEN,
    HttpStatuses.FORBIDDEN,
    "/explanation",
  );
  const read = client.fetchQuery({
    queryKey: buildExplanationKey(SCOPE),
    queryFn: () => Promise.reject(denied),
    retry: false,
  });
  await expect(read).rejects.toBe(denied);
  await waitFor(() => expect(result.current).toBe(ExplanationStates.OFF));
});
