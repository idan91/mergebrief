import { useQuery } from "@tanstack/react-query";

import { buildViewerQueryOptions } from "../queries";
import { ViewerStates } from "../types";

/** Whether the signed-in viewer is an Operator of the Instance, off the session read the Account menu shares; false until it is read. */
export function useViewerOperator(): boolean {
  const viewer = useQuery(buildViewerQueryOptions()).data;
  const operator = viewer?.kind === ViewerStates.SIGNED_IN && viewer.operator;
  return operator;
}
