// The server's own hourly fetch bounds freshness, whatever the page polls.
import { queryOptions } from "@tanstack/react-query";

import {
  apiFetch,
  apiJsonFromResponse,
  SIGNED_OUT_READ,
} from "../../data/apiFetch";
import { parseVersion } from "./schemas";
import { VersionStates, type VersionState } from "./types";
import { resolvePollInterval } from "./utils";

const VERSION_STALE_MS = 60_000;
const VERSION_PATH = "/api/version";

export function buildVersionQueryOptions() {
  return queryOptions({
    queryKey: ["version"],
    staleTime: VERSION_STALE_MS,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => resolvePollInterval(query.state.data),
    refetchIntervalInBackground: false,
    queryFn: async (): Promise<VersionState> => {
      const response = await apiFetch(VERSION_PATH, SIGNED_OUT_READ);
      if (response.status === 401) {
        return { kind: VersionStates.SIGNED_OUT };
      }
      const parsed = parseVersion(
        await apiJsonFromResponse(response, VERSION_PATH),
      );
      if (!parsed.ok) {
        return { kind: VersionStates.UNKNOWN };
      }
      return { kind: VersionStates.KNOWN, snapshot: parsed.value };
    },
  });
}
