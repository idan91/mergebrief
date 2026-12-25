import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExplanationViewStates } from "contract";
import { useEffect, useRef, useState } from "react";
import { ExplanationAttemptStates } from "types/explanation";
import { startExplanation } from "../../mutations";
import { buildExplanationStatusQueryOptions } from "../../queries";
import type { ExplanationScope, ExplanationView } from "../../types";
import { isWaiting, lostAccess } from "../../utils";
import { deriveRun } from "../utils";

export interface ExplanationRunInput {
  scope: ExplanationScope;
  view: ExplanationView | undefined;
  /** When the view last answered, with an explanation or an error. */
  viewReadAt: number;
  refreshing: boolean;
  refresh: () => Promise<unknown>;
}

/** Starts one run and follows it to its end; the server joins a request to a run still going. */
export function useExplanationRun({
  scope,
  view,
  viewReadAt,
  refreshing,
  refresh,
}: ExplanationRunInput) {
  const client = useQueryClient();
  const lock = useRef(false);
  const starter = useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: () => startExplanation(scope),
    onSuccess: (started) => {
      if (!("attempt" in started)) {
        return;
      }
      const { attempt: joined } = started;
      // A joined run is already cached, where `initialData` is ignored.
      const { queryKey } = buildExplanationStatusQueryOptions(scope, joined);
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
  // A view that is off or out of reach names no attempt; keep the one it named.
  const [followed, setFollowed] = useState(shared);
  if (shared && shared !== followed) {
    setFollowed(shared);
  }
  const named = view?.enabled ? shared : (shared ?? followed);
  const status = useQuery(
    buildExplanationStatusQueryOptions(scope, accepted ?? named),
  );
  // Polling stops while the tab is hidden, so the view may see the end first.
  const endedInView =
    !!named && !isWaiting(named) && named.id === status.data?.id;
  const attempt = endedInView ? named : status.data;

  const known = attempt?.id === shared?.id && attempt?.state === shared?.state;
  const ended = !!attempt && !isWaiting(attempt);
  const unseenId = ended && !known ? attempt.id : undefined;
  useEffect(() => {
    if (unseenId !== undefined) {
      void refresh();
    }
  }, [unseenId, refresh]);

  const refused = lostAccess(status.error);
  useEffect(() => {
    if (refused) {
      void refresh();
    }
  }, [refused, refresh]);

  const completed = attempt?.state === ExplanationAttemptStates.COMPLETED;
  const looked = !refreshing && viewReadAt >= status.dataUpdatedAt;
  const run = deriveRun({
    starting: starter.isPending,
    refusal,
    startError: starter.error,
    attempt,
    statusError: status.error,
    missing: completed && looked,
    outdated: view?.state === ExplanationViewStates.HISTORICAL,
    turnedOff: view?.enabled === false,
    checking: refused && (refreshing || viewReadAt < status.errorUpdatedAt),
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
