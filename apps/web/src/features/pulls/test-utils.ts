import { QueryClient } from "@tanstack/react-query";
import type { MockedFunction } from "vitest";

import type { apiFetch } from "../../data/apiFetch";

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
  let answer: (response: Response) => void = () => undefined;
  const reply = new Promise<Response>((resolve) => {
    answer = resolve;
  });
  return { reply, answer };
}
