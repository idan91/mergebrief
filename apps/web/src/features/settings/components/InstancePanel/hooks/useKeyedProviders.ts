import { useQuery } from "@tanstack/react-query";
import type { ConnectionType } from "types";

import { buildConnectionsQueryOptions } from "../../../queries";
import { listKeyedProviders } from "../GeneratorForm/utils";

/** The API providers whose key is in use, read only while `shown`; absent until they are read. */
export function useKeyedProviders(
  shown: boolean,
): ReadonlySet<ConnectionType> | undefined {
  const { data } = useQuery({
    ...buildConnectionsQueryOptions(),
    enabled: shown,
  });
  return data === undefined ? undefined : listKeyedProviders(data);
}
