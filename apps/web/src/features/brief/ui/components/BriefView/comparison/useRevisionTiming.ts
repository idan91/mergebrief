import { useEffect, useRef } from "react";
import type { ExplanationState } from "../../../../explanation/types";
import { CompareParams } from "../../../../model/comparison/types";
import type { UseComparisonOverlayValue } from "./useComparisonOverlay";

interface SelectionTiming {
  selection: string;
  ready: boolean;
  prose: boolean;
}

export function markComparison(
  name: string,
  detail: Record<string, string | boolean>,
) {
  try {
    performance.mark("comparison." + name, { detail });
  } catch {
    // A browser can disable User Timing.
  }
}

export function useRevisionTiming(
  overlay: UseComparisonOverlayValue,
  explanation: ExplanationState,
  permittedResultId?: string,
) {
  const last = useRef<SelectionTiming | undefined>(undefined);
  const {
    activeCompare: comparison,
    compareState: { view },
    spanKey,
    revisionPending,
  } = overlay;
  const review = comparison === CompareParams.LAST_REVIEW;
  const lead = review ? overlay.delta?.summary : overlay.narrative?.overview;
  const effects = review ? overlay.delta?.effects : overlay.narrative?.effects;
  const prose = Boolean(
    lead?.trim() || effects?.some((effect) => effect.text?.trim()),
  );
  useEffect(() => {
    if (comparison === CompareParams.OFF) {
      last.current = undefined;
      return;
    }
    const selection = JSON.stringify([comparison, view, spanKey]);
    if (last.current?.selection !== selection) {
      last.current = { selection, ready: false, prose: false };
      markComparison("view", { comparison, view, explanation });
      if (permittedResultId) {
        markComparison("answer", { comparison, view, permittedResultId });
      }
    }
    if (!revisionPending && !last.current.ready) {
      last.current.ready = true;
      markComparison("ready", { comparison, view, explanation, prose });
    }
    if (!revisionPending && prose && !last.current.prose) {
      last.current.prose = true;
      markComparison("prose", { comparison, view, explanation });
    }
  }, [
    comparison,
    view,
    spanKey,
    revisionPending,
    explanation,
    prose,
    permittedResultId,
  ]);
}
