import { useEffect, useRef } from "react";
import type { ExplanationState } from "../../../../explanation/types";
import { CompareParams } from "../../../../model/comparison/types";
import type { UseComparisonOverlayValue } from "./useComparisonOverlay";

interface SelectionTiming {
  selection: string;
  ready: boolean;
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
) {
  const last = useRef<SelectionTiming | undefined>(undefined);
  const {
    activeCompare: comparison,
    compareState: { view },
    selectionKey,
    revisionPending,
  } = overlay;
  const prose = Boolean(
    comparison === CompareParams.LAST_REVIEW
      ? overlay.delta
      : overlay.narrative,
  );
  useEffect(() => {
    if (comparison === CompareParams.OFF) {
      last.current = undefined;
      return;
    }
    const selection = JSON.stringify([comparison, view, selectionKey]);
    if (last.current?.selection !== selection) {
      last.current = { selection, ready: false };
      markComparison("view", { comparison, view, explanation });
    }
    if (!revisionPending && !last.current.ready) {
      last.current.ready = true;
      markComparison("ready", { comparison, view, explanation, prose });
    }
  }, [comparison, view, selectionKey, revisionPending, explanation, prose]);
}
