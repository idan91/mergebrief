import type { CombinedAttemptResponse } from "contract";
import type { CombinedStatus } from "persistence";
import { CombinedAttemptStates } from "types/combined";
import type { Mutable } from "types/utils";
import type { PullRequestAccess } from "../../../../access/types";
import { fetchFreshRepository } from "../../logic/fresh-repository";
import type { BriefQuery } from "../reads/schemas";
import type { CombinedReading, CombinedServices, RequestResult } from "./types";

export async function requestCombined(
  services: CombinedServices,
  access: PullRequestAccess,
  reading: CombinedReading,
  span: BriefQuery,
  quoteId: string,
): Promise<RequestResult> {
  const fresh = await fetchFreshRepository(access.github, access.repoId);
  if (!fresh.ok) {
    return fresh;
  }

  const viewer = { ...access, repoFullName: fresh.value.info.fullName };
  return services.submit(viewer, reading.target, span, quoteId);
}

export function shapeAttempt(status: CombinedStatus): CombinedAttemptResponse {
  const { id, state, startedAt } = status;
  const attempt: Mutable<CombinedAttemptResponse> = {
    id: String(id),
    state,
    startedAt: startedAt.toISOString(),
  };
  const running =
    state === CombinedAttemptStates.WAITING ||
    state === CombinedAttemptStates.DISPATCHING ||
    state === CombinedAttemptStates.VALIDATING;
  const end = running ? Date.now() : status.finishedAt?.getTime();
  if (status.reason) {
    attempt.reason = status.reason;
  }
  if (end === undefined) {
    return attempt;
  }
  const elapsedMs = Math.max(0, end - startedAt.getTime());
  return { ...attempt, elapsedMs };
}
