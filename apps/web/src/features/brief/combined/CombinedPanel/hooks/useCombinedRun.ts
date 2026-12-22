import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { CombinedAttemptStates } from "types/combined";
import { startCombined } from "../../mutations";
import { buildCombinedStatusQueryOptions } from "../../queries";
import type { CombinedScope, CombinedView } from "../../types";
import { isWaiting } from "../../utils";
import { deriveRun } from "../utils";

export interface CombinedRunInput {
  scope: CombinedScope;
  view: CombinedView | undefined;
  /** When the view last answered, with an explanation or an error. */
  viewReadAt: number;
  refreshing: boolean;
  refresh: () => Promise<unknown>;
}

/** Starts one run and follows it to its end; the server joins a request to a run still going. */
export function useCombinedRun({
  scope,
  view,
  viewReadAt,
  refreshing,
  refresh,
}: CombinedRunInput) {
  const client = useQueryClient();
  const lock = useRef(false);
  const starter = useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: () => startCombined(scope),
    onSuccess: (started) => {
      if (!("attempt" in started)) {
        return;
      }
      const { attempt: joined } = started;
      // A joined run is already cached, where `initialData` is ignored.
      const { queryKey } = buildCombinedStatusQueryOptions(scope, joined);
      client.setQueryData(queryKey, (cached) => cached && joined);
    },
    onSettled: async (started) => {
      const accepted = started && "attempt" in started;
      if (!accepted) {
        await refresh();
      }
      lock.current = false;
    },
  });
  const started = starter.data;
  const accepted =
    started && "attempt" in started ? started.attempt : undefined;
  const refusal = started && "refusal" in started ? started.refusal : undefined;
  const shared = view?.attempt;
  const status = useQuery(
    buildCombinedStatusQueryOptions(scope, accepted ?? shared),
  );
  const attempt = status.data;

  const known = attempt?.id === shared?.id && attempt?.state === shared?.state;
  const ended = !!attempt && !isWaiting(attempt);
  const unseenId = ended && !known ? attempt.id : undefined;
  useEffect(() => {
    if (unseenId !== undefined) {
      void refresh();
    }
  }, [unseenId, refresh]);

  const completed = attempt?.state === CombinedAttemptStates.COMPLETED;
  const looked = !refreshing && viewReadAt >= status.dataUpdatedAt;
  const run = deriveRun({
    starting: starter.isPending,
    refusal,
    startError: starter.error,
    attempt,
    statusError: status.error,
    missing: completed && looked,
  });

  function start() {
    if (lock.current) {
      return;
    }
    lock.current = true;
    starter.mutate();
  }

  return { run, start, asked: !starter.isIdle };
}
