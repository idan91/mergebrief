import { skipToken, useQuery } from "@tanstack/react-query";

import { buildCombinedKey, readCombined } from "./queries";
import {
  ExplanationStates,
  type CombinedScope,
  type ExplanationState,
} from "./types";
import { deriveExplanation, lostAccess } from "./utils";

/** Follows the explanation the panel reads, without a request of its own. */
export function useExplanation(
  scope: CombinedScope | undefined,
): ExplanationState {
  const { data, error } = useQuery({
    queryKey: buildCombinedKey(scope),
    queryFn: scope ? ({ signal }) => readCombined(scope, signal) : skipToken,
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
