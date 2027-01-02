import type { MockedFunction } from "vitest";

import { readRequestUrl } from "@web/test/requests";

export const CONNECTIONS_PATH = "/api/instance-settings/connections";

export function countConnectionReads(
  fetchMock: MockedFunction<typeof fetch>,
): number {
  return fetchMock.mock.calls.filter(([input]) =>
    readRequestUrl(input).includes(CONNECTIONS_PATH),
  ).length;
}
