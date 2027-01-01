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
  type ExplanationView,
} from "./types";
import { deriveExplanation, lostAccess } from "./utils";

interface ExplanationReading {
  state: ExplanationState;
  resultId: string | undefined;
}

function selectReading(view: ExplanationView): ExplanationReading {
  const state = deriveExplanation(view);
  const current = state === ExplanationStates.CURRENT && view.result?.current;
  return { state, resultId: current ? view.result?.id : undefined };
}

/** Follows the explanation the panel reads, without a request of its own. */
export function useExplanationReading(
  scope: ExplanationScope | undefined,
): ExplanationReading {
  const { data, error } = useQuery({
    queryKey: buildExplanationKey(scope),
    queryFn: scope ? (context) => readExplanation(scope, context) : skipToken,
    enabled: false,
    retry: shouldRetryRead,
    gcTime: 0,
    select: selectReading,
  });
  if (!scope || lostAccess(error)) {
    return { state: ExplanationStates.OFF, resultId: undefined };
  }
  return data ?? { state: ExplanationStates.NONE, resultId: undefined };
}

export function useExplanation(
  scope: ExplanationScope | undefined,
): ExplanationState {
  const { state } = useExplanationReading(scope);
  return state;
}
