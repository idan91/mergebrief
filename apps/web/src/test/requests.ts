import type { MockedFunction } from "vitest";

/** Answers every stubbed request with `status` and `body` as JSON. */
export function answerWith(
  fetchMock: MockedFunction<typeof fetch>,
  status: number,
  body: unknown,
): void {
  fetchMock.mockResolvedValue(Response.json(body, { status }));
}

/** The address of a request `fetch` was called with; empty when there was no call. */
export function readRequestUrl(input: RequestInfo | URL | undefined): string {
  if (input === undefined) {
    return "";
  }
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
}
