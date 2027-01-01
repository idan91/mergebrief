import { EXPLANATION_TIMEOUT_MS } from "brief-core/explanation-policy";
import {
  ExplanationViewStates,
  type ExplanationResponse,
  type ExplanationResult,
} from "contract";
import {
  createExplanationRequests,
  createGenerationProjection,
  type ExplanationStatus,
  createExplanationHistory,
  GenerationKinds,
  type HistoryTarget,
  ObservationKinds,
  type ObservationIdentity,
} from "persistence";
import { PrStates } from "types/pull-requests";
import { GenerationStatuses } from "types/generations";
import type { PullRequestAccess } from "../../../../access/types";
import { sha256Hex } from "../../../auth/session/utils";
import type {
  ExplanationBrief,
  ExplanationContext,
  ExplanationReading,
} from "./types";

/** The worker has its initial explanation budget to read GitHub and prepare the parts before queueing. */
const QUEUE_GRACE_MS = EXPLANATION_TIMEOUT_MS;

/** An explanation rests on the stored request alone; any other source withholds it. */
async function checkSource({ kind }: ObservationIdentity): Promise<boolean> {
  return kind === ObservationKinds.REQUEST;
}

export async function readResults(
  ctx: ExplanationContext,
  access: PullRequestAccess,
  reading: ExplanationReading,
): Promise<readonly ExplanationResult[]> {
  if (!reading.policy) {
    return [];
  }
  const history = createExplanationHistory(ctx.handle, access.rowScope);
  const results = await history.results(reading.target, checkSource);
  const digest = sha256Hex(reading.brief.body);
  return results.map((item, index) => {
    const current =
      index === 0 && reading.current && item.briefDigest === digest;
    return { ...item, current };
  });
}

export function shapeExplanation(
  reading: ExplanationReading,
  results: readonly ExplanationResult[],
): ExplanationResponse {
  const enabled = reading.policy !== undefined;
  const { canRequest, offForInstance } = reading;
  const [result] = results;
  if (offForInstance) {
    const state = ExplanationViewStates.DISABLED;
    return { state, enabled, canRequest, offForInstance };
  }
  if (!result) {
    const state = enabled
      ? ExplanationViewStates.ORDINARY_ONLY
      : ExplanationViewStates.DISABLED;
    return { state, enabled, canRequest };
  }
  if (!result.current) {
    const state = ExplanationViewStates.HISTORICAL;
    return { state, enabled, canRequest, outdatedResult: result };
  }
  return { state: ExplanationViewStates.CURRENT, enabled, canRequest, result };
}

export async function readAttempt(
  ctx: ExplanationContext,
  access: PullRequestAccess,
  reading: ExplanationBrief,
): Promise<ExplanationStatus | undefined> {
  if (!reading.policy) {
    return undefined;
  }
  const requests = createExplanationRequests(ctx.handle, access.rowScope);
  const selection = {
    briefDigest: sha256Hex(reading.brief.body),
    merged: access.row.state === PrStates.MERGED,
  };
  return requests.status(reading.target, selection, checkSource);
}

export function readRequestStatus(
  ctx: ExplanationContext,
  access: PullRequestAccess,
  target: HistoryTarget,
  id: bigint,
): Promise<ExplanationStatus | undefined> {
  const requests = createExplanationRequests(ctx.handle, access.rowScope);
  return requests.status(target, id, checkSource);
}

/** Whether the worker may still queue the automatic explanation of this Brief. */
export async function isAutomaticDue(
  ctx: ExplanationContext,
  access: PullRequestAccess,
  { automatic, brief }: ExplanationReading,
): Promise<boolean> {
  if (!automatic) {
    return false;
  }
  const generations = createGenerationProjection(ctx.handle, access.rowScope);
  const run = await generations.get({
    pullRequestId: brief.pullRequestId,
    headSha: brief.headSha,
    baselineSha: null,
    kind: GenerationKinds.BRIEF,
  });
  switch (run?.status) {
    case GenerationStatuses.PENDING:
    case GenerationStatuses.RUNNING:
      return true;
    case GenerationStatuses.SUCCEEDED:
      return Date.now() - run.updatedAt.getTime() < QUEUE_GRACE_MS;
    default:
      return false;
  }
}
