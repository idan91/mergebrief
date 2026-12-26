import {
  CombinedViewStates,
  type CombinedResponse,
  type CombinedResult,
} from "contract";
import {
  createCombinedRequests,
  type CombinedStatus,
  createCombinedHistory,
  ObservationKinds,
  type ObservationIdentity,
} from "persistence";
import type { PullRequestAccess } from "../../../../access/types";
import { sha256Hex } from "../../../auth/session/utils";
import type { CombinedContext, CombinedReading } from "./types";

function createSourceCheck(
  ctx: CombinedContext,
  access: PullRequestAccess,
  reading: CombinedReading,
) {
  return async ({ kind, reference, version }: ObservationIdentity) => {
    if (kind === ObservationKinds.REQUEST) {
      return true;
    }
    if (
      kind !== ObservationKinds.DISCUSSION ||
      !ctx.combined?.canReadDiscussion
    ) {
      return false;
    }
    return ctx.combined.canReadDiscussion(access, reading.target, {
      kind,
      reference,
      version,
    });
  };
}

export async function readResults(
  ctx: CombinedContext,
  access: PullRequestAccess,
  reading: CombinedReading,
): Promise<readonly CombinedResult[]> {
  if (!reading.policy?.display) {
    return [];
  }
  const history = createCombinedHistory(ctx.handle, access.rowScope);
  const check = createSourceCheck(ctx, access, reading);
  const results = await history.results(reading.target, check);
  const digest = sha256Hex(reading.brief.body);
  return results.map((item, index) => {
    const current =
      index === 0 && reading.current && item.briefDigest === digest;
    return { ...item, current };
  });
}

export function shapeCombined(
  reading: CombinedReading,
  results: readonly CombinedResult[],
): CombinedResponse {
  const enabled = reading.policy?.display === true;
  const { canRequest } = reading;
  const [result] = results;
  if (!result) {
    const state = enabled
      ? CombinedViewStates.ORDINARY_ONLY
      : CombinedViewStates.DISABLED;
    return { state, enabled, canRequest };
  }
  if (!result.current) {
    return { state: CombinedViewStates.HISTORICAL, enabled, canRequest };
  }
  return { state: CombinedViewStates.CURRENT, enabled, canRequest, result };
}

export async function readAttempt(
  ctx: CombinedContext,
  access: PullRequestAccess,
  reading: CombinedReading,
  id?: bigint,
): Promise<CombinedStatus | undefined> {
  if (!reading.policy?.display) {
    return undefined;
  }
  const requests = createCombinedRequests(ctx.handle, access.rowScope);
  const check = createSourceCheck(ctx, access, reading);
  return requests.status(
    reading.target,
    id ?? { briefDigest: sha256Hex(reading.brief.body) },
    check,
  );
}
