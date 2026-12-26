import { skipToken, useQuery } from "@tanstack/react-query";

import {
  buildExplanationKey,
  readExplanation,
  shouldRetryRead,
} from "./queries";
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
    queryFn: scope ? (context) => readExplanation(scope, context) : skipToken,
    enabled: false,
    retry: shouldRetryRead,
    gcTime: 0,
    select: deriveExplanation,
  });
  if (!scope || lostAccess(error)) {
    return ExplanationStates.OFF;
  }
  return data ?? ExplanationStates.NONE;
}
