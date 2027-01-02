import { LocalBriefKinds, type LocalBriefSummary } from "contract";
import type { BriefSearch } from "../comparison/compare-state";
import { CompareParams } from "../comparison/types";

export interface LegacyDeltaRedirect {
  briefId: string;
  search: BriefSearch;
}

/**
 * A Delta link opens its head Brief with Your last review compared. `null`
 * renders the Delta directly: without a local head Brief bound to this Delta,
 * a redirect would silently swap its baseline.
 */
export function resolveLegacyDeltaRedirect(
  artifacts: LocalBriefSummary[],
  briefId: string,
): LegacyDeltaRedirect | null {
  const delta = artifacts.find(
    (artifact) =>
      artifact.id === briefId &&
      artifact.artifactKind === LocalBriefKinds.DELTA,
  );
  if (!delta) {
    return null;
  }

  const headBrief = artifacts.find(
    (artifact) =>
      artifact.artifactKind === LocalBriefKinds.BRIEF &&
      artifact.repo === delta.repo &&
      artifact.number === delta.number &&
      artifact.sha === delta.headSha,
  );
  if (headBrief?.comparisons?.lastReview?.deltaId !== delta.id) {
    return null;
  }

  return {
    briefId: headBrief.id,
    search: { view: "changes", compare: CompareParams.LAST_REVIEW },
  };
}
