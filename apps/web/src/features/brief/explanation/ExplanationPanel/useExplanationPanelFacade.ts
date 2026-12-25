import { useQuery } from "@tanstack/react-query";
import { ExplanationViewStates } from "contract";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  buildExplanationQueryOptions,
  buildSavedExplanationQueryOptions,
} from "../queries";
import { isTurnedOff, lostAccess } from "../utils";
import type { ExplanationPanelProps } from ".";
import { useExplanationRun } from "./hooks/useExplanationRun";
import { RunFailures, RunPhases } from "./types";
import { canRetry, isOnScreen } from "./utils";

export function useExplanationPanelFacade({
  scope,
  announce,
  readOnly = false,
}: ExplanationPanelProps) {
  const { t } = useTranslation();
  const region = useRef<HTMLElement>(null);
  const query = useQuery(buildExplanationQueryOptions(scope));
  const { data, error, dataUpdatedAt, errorUpdatedAt, isFetching } = query;
  const view = lostAccess(error) ? undefined : data;
  const { run, start, asked } = useExplanationRun({
    scope,
    view,
    viewReadAt: Math.max(dataUpdatedAt, errorUpdatedAt),
    refreshing: isFetching,
    refresh: query.refetch,
  });

  const outdated = view?.state === ExplanationViewStates.HISTORICAL;
  const saved = useQuery(buildSavedExplanationQueryOptions(scope, outdated));
  const older = outdated ? (saved.data ?? undefined) : undefined;
  const result = view?.result ?? older;

  const off = isTurnedOff(view);
  const allowed = !off && view?.canRequest === true && !readOnly;

  const settled = !!view?.result;
  const running = run.phase === RunPhases.RUNNING;

  const failure = run.phase === RunPhases.FAILED ? run.failure : undefined;
  const sentence = failure && t(`explanation.failure.${failure}`);
  const ending = settled ? t("explanation.stage.ready") : (sentence ?? "");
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
    offForInstance: view?.offForInstance === true,
    result,
    arrived: asked,
    outdated: outdated && !!older,
    showCard: !settled && offered,
    run,
    ask: allowed && retryable ? ask : undefined,
  };
}
