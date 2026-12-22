import { useQuery } from "@tanstack/react-query";
import { CombinedViewStates } from "contract";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { UnknownValues } from "@web/utils/open-enum/types";
import {
  buildCombinedQueryOptions,
  buildSavedCombinedQueryOptions,
} from "../queries";
import { lostAccess } from "../utils";
import type { CombinedPanelProps } from ".";
import { useCombinedRun } from "./hooks/useCombinedRun";
import { RunFailures, RunPhases } from "./types";
import { canRetry, isOnScreen } from "./utils";

export function useCombinedPanelFacade({
  scope,
  announce,
  onWaiting,
  readOnly = false,
}: CombinedPanelProps) {
  const { t } = useTranslation();
  const region = useRef<HTMLElement>(null);
  const query = useQuery(buildCombinedQueryOptions(scope));
  const { data, error, dataUpdatedAt, errorUpdatedAt, isFetching } = query;
  const view = lostAccess(error) ? undefined : data;
  const { run, start, asked } = useCombinedRun({
    scope,
    view,
    viewReadAt: Math.max(dataUpdatedAt, errorUpdatedAt),
    refreshing: isFetching,
    refresh: query.refetch,
  });

  const outdated = view?.state === CombinedViewStates.HISTORICAL;
  const saved = useQuery(buildSavedCombinedQueryOptions(scope, outdated));
  const older = outdated ? (saved.data ?? undefined) : undefined;
  const result = view?.result ?? older;

  const off =
    !view?.enabled ||
    view.state === CombinedViewStates.DISABLED ||
    view.state === UnknownValues.UNKNOWN;
  const allowed = !off && view.canRequest && !readOnly;

  const settled = !!view?.result;
  const running = run.phase === RunPhases.RUNNING;
  const waiting = running && !settled;
  useLayoutEffect(() => {
    onWaiting?.(waiting);
    return () => onWaiting?.(false);
  }, [waiting, onWaiting]);

  const failure = run.phase === RunPhases.FAILED ? run.failure : undefined;
  const sentence = failure && t(`combined.failure.${failure}`);
  const ending = settled ? t("combined.stage.ready") : (sentence ?? "");
  const heard = useRef<string>(undefined);
  useEffect(() => {
    if (!view && !ending) {
      return;
    }
    const changed = heard.current !== undefined && heard.current !== ending;
    heard.current = ending;
    // The card says its own failure; the page repeats it to a reader who scrolled on.
    const unseen = settled || !isOnScreen(region.current);
    if (changed && ending && unseen) {
      announce(ending);
    }
  }, [view, settled, ending, announce]);

  function ask() {
    region.current?.focus({ preventScroll: true });
    start();
  }

  // The one sentence left to say once the explanations themselves are gone.
  const stopped =
    off && (failure === RunFailures.DISABLED || failure === RunFailures.DENIED);
  const failed = failure !== undefined && (allowed || asked || stopped);
  const offered = allowed || running || failed;
  const retryable = failure === undefined || canRetry(failure);
  return {
    region,
    off: off && !stopped,
    result,
    arrived: asked,
    outdated: outdated && !!older,
    showCard: !settled && offered,
    run,
    ask: allowed && retryable ? ask : undefined,
  };
}
