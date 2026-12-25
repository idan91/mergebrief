import { skipToken, useQuery } from "@tanstack/react-query";

import { buildExplanationKey, readExplanation } from "./queries";
import {
  ExplanationStates,
  type ExplanationScope,
  type ExplanationState,
} from "./types";
import { deriveExplanation, lostAccess } from "./utils";

/** Follows the explanation the panel reads, without a request of its own. */
export function useExplanation(
  scope: ExplanationScope | undefined,
): ExplanationState {
  const { data, error } = useQuery({
    queryKey: buildExplanationKey(scope),
    queryFn: scope ? ({ signal }) => readExplanation(scope, signal) : skipToken,
    enabled: false,
    retry: false,
    gcTime: 0,
    select: deriveExplanation,
  });
  if (!scope || lostAccess(error)) {
    return ExplanationStates.OFF;
  }
  return data ?? ExplanationStates.NONE;
}
