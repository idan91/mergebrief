import type { AllowedAccountCandidateView, AllowedEntryView } from "contract";

/** The installed accounts the list does not hold yet, by GitHub id, in GitHub's order. */
export function listUnlistedCandidates(
  candidates: readonly AllowedAccountCandidateView[],
  listed: readonly AllowedEntryView[],
): readonly AllowedAccountCandidateView[] {
  const listedIds = new Set(listed.map((entry) => entry.githubId));
  return candidates.filter((candidate) => !listedIds.has(candidate.githubId));
}

/** The candidate whose Add takes focus once `githubId` is added: the next one; none sends focus to Add an account. */
export function pickFocusAfterAdd(
  offered: readonly AllowedAccountCandidateView[],
  githubId: string,
): string | undefined {
  const index = offered.findIndex(
    (candidate) => candidate.githubId === githubId,
  );
  if (index === -1) {
    return undefined;
  }
  return offered[index + 1]?.githubId;
}
