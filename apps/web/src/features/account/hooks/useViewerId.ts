import { useQuery } from "@tanstack/react-query";

import { buildViewerQueryOptions } from "../queries";
import { ViewerStates } from "../types";

/** The signed-in viewer's GitHub user id, off the session read the Account menu shares. */
export function useViewerId(): string | undefined {
  const viewer = useQuery(buildViewerQueryOptions()).data;
  const id = viewer?.kind === ViewerStates.SIGNED_IN ? viewer.id : undefined;
  return id;
}
