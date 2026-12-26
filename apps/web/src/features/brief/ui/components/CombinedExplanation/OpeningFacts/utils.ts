import type { TFunction } from "i18next";
import { Specificities, type IntentCheck } from "brief-core/types";

import {
  countIntentItems,
  partitionIntentCheck,
} from "../../BriefView/IntentBar/utils";

function describeMetGoals(t: TFunction, met: number, stated: number): string {
  if (met === stated) {
    return t("combined.explanation.goalsMet", { count: stated });
  }
  return t("combined.explanation.goalsPartlyMet", { met, count: stated });
}

/** The brief's own intent check in a sentence or two; `undefined` when it has nothing to say. */
export function describeGoals(
  t: TFunction,
  intentCheck: IntentCheck,
): string | undefined {
  if (intentCheck.specificity !== Specificities.PRECISE) {
    return undefined;
  }
  const { checksOut, needsALook } = partitionIntentCheck(intentCheck);
  const unstated = intentCheck.doneButUnstated.length;
  const stated = countIntentItems([...checksOut, ...needsALook]) - unstated;

  const sentences: string[] = [];
  if (stated > 0) {
    const met = intentCheck.accomplished.length;
    sentences.push(describeMetGoals(t, met, stated));
  }
  if (unstated > 0) {
    sentences.push(t("combined.explanation.unstated", { count: unstated }));
  }
  return sentences.join(" ") || undefined;
}
