import {
  buildHighlightSnapshot,
  readHighlights,
  type HighlightSelection,
} from "brief-core/highlights";
import type { RevisionEffect, RevisionHighlights } from "brief-core/types";
import type { ExplanationResult } from "contract";
import type { TermSource } from "../TermText/types";
import type { TermHighlight, TermHighlights } from "../TermText/highlights";
import type { ExplanationSectionView } from "./sections";

export interface ExplanationHighlights {
  span: HighlightSelection;
  effects: readonly RevisionEffect[];
  stored: RevisionHighlights;
}

export function locateHighlights(
  result: ExplanationResult,
  sections: readonly ExplanationSectionView[] | undefined,
  highlights: ExplanationHighlights | undefined,
): TermHighlights {
  const bySource = new Map<TermSource, TermHighlight[]>();
  if (!highlights) {
    return bySource;
  }
  const { span, effects, stored } = highlights;
  const snapshot = buildHighlightSnapshot(
    { result, previousBase: span.previousBase },
    span,
  );
  if (!snapshot) {
    return bySource;
  }
  const ranges = readHighlights(snapshot, effects, stored);
  for (const range of ranges) {
    const index = Number(range.point.slice(1));
    let item: TermSource | undefined;
    if (range.point.startsWith("p")) {
      item = result.answer.outcomes[index];
    } else if (range.point.startsWith("s")) {
      item = result.answer.smaller?.[index];
    } else {
      item = sections?.find((section) => section.number === index + 1);
    }
    if (!item) {
      continue;
    }
    const group = bySource.get(item) ?? [];
    group.push(range);
    bySource.set(item, group);
  }
  return bySource;
}
