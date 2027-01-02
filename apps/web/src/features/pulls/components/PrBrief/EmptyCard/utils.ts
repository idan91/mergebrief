import type { TFunction } from "i18next";
import type { PrSummary } from "../../../types";
import { isNoLongerOpen } from "../../../utils/pr-state";

/** What decides whether the default "next push" promise holds. */
export type EmptyCopyFacts = Pick<PrSummary, "appInstalled" | "state">;

/**
 * The line replacing the default empty copy, which promises a run on the
 * next push. A closed or merged installation PR gets none. A url row keeps
 * the default: it names the App-installed repositories its promise holds for.
 */
export function buildEmptyCopyOverride(
  t: TFunction,
  facts: EmptyCopyFacts,
): string | undefined {
  if (!facts.appInstalled) {
    return undefined;
  }
  if (isNoLongerOpen(facts.state)) {
    return t("pulls.empty.notOpenCopy");
  }
  return undefined;
}
