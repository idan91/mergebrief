import { useQuery } from "@tanstack/react-query";
import type { ConnectionType } from "types";

import { buildConnectionsQueryOptions } from "../queries";
import { isOperatorOnlyFailure, listFailingProviders } from "../utils";

/**
 * The model providers whose key in use is failing, off the Connections read
 * the list shares; empty until the read answers and while it fails. It asks
 * only while `asks` holds, and an operator-only refusal settles. The list's
 * own observer polls while a key waits; this one never does.
 */
export function useFailingProviders(
  asks: boolean,
  staleTime?: number,
): readonly ConnectionType[] {
  const options = buildConnectionsQueryOptions();
  if (staleTime !== undefined) {
    options.staleTime = staleTime;
  }
  const connections = useQuery({
    ...options,
    refetchInterval: false,
    enabled: (query) => {
      const refusedRead = isOperatorOnlyFailure(query.state.error);
      return asks && !refusedRead;
    },
  });

  return connections.data === undefined
    ? []
    : listFailingProviders(connections.data);
}
