import type { ExplanationAttemptResponse } from "contract";
import type { ExplanationStatus } from "persistence";
import { ExplanationAttemptStates } from "types/explanation";
import type { Mutable } from "types/utils";
import type { PullRequestAccess } from "../../../../access/types";
import { fetchFreshRepository } from "../../logic/fresh-repository";
import type { BriefQuery } from "../reads/schemas";
import type {
  ExplanationReading,
  ExplanationServices,
  RequestResult,
} from "./types";

export async function requestExplanation(
  services: ExplanationServices,
  access: PullRequestAccess,
  reading: ExplanationReading,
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

export function shapeAttempt(
  status: ExplanationStatus,
): ExplanationAttemptResponse {
  const { id, state, startedAt } = status;
  const attempt: Mutable<ExplanationAttemptResponse> = {
    id: String(id),
    state,
    startedAt: startedAt.toISOString(),
  };
  const running =
    state === ExplanationAttemptStates.WAITING ||
    state === ExplanationAttemptStates.DISPATCHING ||
    state === ExplanationAttemptStates.VALIDATING;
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
