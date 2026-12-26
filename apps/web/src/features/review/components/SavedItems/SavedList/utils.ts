import type { ExplanationResult } from "contract";
import type { TFunction } from "i18next";
import { SavedItemStatuses, SavedItemTargetKinds } from "types/reviews";

import type {
  SavedItemsScope,
  WireSavedItem,
} from "../../../session/saved-items/types";
import { isPlaced } from "../../../session/saved-items/utils";
import type { SavedGroup } from "../types";
import type { SavedItemView } from "./types";

export interface SavedItemLookup {
  scope: SavedItemsScope;
  groups: readonly SavedGroup[];
  /** The explanation on screen, whose outcomes lend their titles. */
  displayedResult: ExplanationResult | undefined;
}

/** A saved item in the words of the screen it is read on. */
export function describeSavedItem(
  t: TFunction,
  item: WireSavedItem,
  { scope, groups, displayedResult }: SavedItemLookup,
): SavedItemView {
  const { kind, id } = item.lastVerified.target;
  const placed = isPlaced(item, scope);
  const shared = {
    id: item.id,
    missing: placed ? t("review.saved.hidden") : t("review.saved.unplaced"),
    changed: item.status === SavedItemStatuses.PREMISE_CHANGED,
    note: item.wording,
  };

  if (kind === SavedItemTargetKinds.OUTCOME) {
    const title = placed ? findOutcomeTitle(displayedResult, id) : undefined;
    const facts = t("review.saved.outcome");
    return { ...shared, title, facts, isOutcome: true, ordinal: undefined };
  }

  const group = placed ? groups.find((entry) => entry.id === id) : undefined;
  if (group === undefined) {
    const facts = t("review.saved.group");
    return {
      ...shared,
      title: undefined,
      facts,
      isOutcome: false,
      ordinal: undefined,
    };
  }
  return {
    ...shared,
    title: group.name,
    facts: t("review.saved.groupFacts", { count: group.chunkCount }),
    isOutcome: false,
    ordinal: group.ordinal,
  };
}

/** An outcome is saved as `<result>:<outcome>`, so another explanation's never matches. */
function findOutcomeTitle(
  result: ExplanationResult | undefined,
  target: string,
): string | undefined {
  const outcomes = result?.answer.outcomes ?? [];
  return outcomes.find(({ id }) => `${result?.id}:${id}` === target)?.title;
}
