import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { countExplanationRuns } from "brief-core/explanation-policy";
import type { ExplanationEstimateResponse } from "contract";
import {
  createExplanationRequests,
  ExplanationOrigins,
  prepareExplanation,
  type AppDatabase,
  type ExplanationRoute,
  type ExplanationInputs,
  type HistoryTarget,
} from "persistence";
import { PrStates } from "types/pull-requests";
import type { Mutable } from "types/utils";
import {
  AccessFootings,
  type PullRequestAccess,
} from "../../../../access/types";
import { parseOwnerAndName } from "../../utils";
import type { BriefQuery } from "../reads/schemas";
import { confirmMergedRevision } from "./read-merged-head";
import type { ExplanationServices, MergedExplanationHeads } from "./types";

/** How long an estimate can be confirmed. */
const VALID_MS = 300_000;
/** How long a confirmed request may wait for the worker, as an automatic one may. */
const QUEUE_MS = 3_600_000;
const KEY_BYTES = 32;
const TIME_DIGITS = 12;
const QUOTE_DIGITS = 64;

function sign(
  key: Buffer,
  access: PullRequestAccess,
  target: HistoryTarget,
  inputs: ExplanationInputs,
  expiry: number,
) {
  const { channel, id, grantId, reviewerId } = access.session;
  const deadline = expiry.toString(16).padStart(TIME_DIGITS, "0");
  const identity = JSON.stringify([
    deadline,
    channel,
    String(id),
    String(grantId),
    String(reviewerId),
    String(access.repoId),
    String(target.pullRequestId),
    String(target.briefId),
    inputs,
  ]);
  const signature = createHmac("sha256", key).update(identity).digest("hex");
  return (deadline + signature).slice(0, QUOTE_DIGITS);
}

async function prepare(
  handle: AppDatabase,
  route: ExplanationRoute,
  mergedHeads: MergedExplanationHeads,
  access: PullRequestAccess,
  target: HistoryTarget,
  span: BriefQuery,
) {
  const repo = parseOwnerAndName(access.repoFullName);
  if (!repo || access.footing !== AccessFootings.REVIEWER) {
    return { ok: false, error: "denied" } as const;
  }
  const reader = access.github.forRepo(repo);
  const merged = access.row.state === PrStates.MERGED;
  const comparison = merged
    ? {
        ...reader,
        fetchPullRequest: () =>
          confirmMergedRevision(mergedHeads, access, span, reader),
      }
    : reader;
  return prepareExplanation(
    handle,
    {
      ...target,
      ctx: access.rowScope,
      origin: ExplanationOrigins.REVIEWER,
      repoId: access.repoId,
      prNumber: access.prNumber,
      baseSha: span.base,
      headSha: span.head,
    },
    comparison,
    route,
  );
}

export function createExplanationServices(
  handle: AppDatabase,
  route: ExplanationRoute,
  mergedHeads: MergedExplanationHeads,
): ExplanationServices {
  // A restart invalidates outstanding estimates. No quote is a durable authorisation.
  const key = randomBytes(KEY_BYTES);
  return {
    async submit(access, target, span, quoteId) {
      const expiry = Number.parseInt(quoteId.slice(0, TIME_DIGITS), 16);
      const now = Date.now();
      if (
        !Number.isSafeInteger(expiry) ||
        expiry <= now ||
        expiry > now + VALID_MS
      ) {
        return { ok: false, error: "expired" };
      }
      const prepared = await prepare(
        handle,
        route,
        mergedHeads,
        access,
        target,
        span,
      );
      if (!prepared.ok) {
        return {
          ok: false,
          error: prepared.error === "disabled" ? "disabled" : "stale",
        };
      }
      const { inputs } = prepared.value;
      const expected = sign(key, access, target, inputs, expiry);
      if (
        quoteId.length !== expected.length ||
        !timingSafeEqual(Buffer.from(quoteId), Buffer.from(expected))
      ) {
        return { ok: false, error: "expired" };
      }
      const { id, channel, reviewerId, grantId } = access.session;
      const requests = createExplanationRequests(handle, access.rowScope, {
        consumerAvailable: true,
      });
      const { mergedAt } = prepared.value;
      const confirmedMerge = mergedAt
        ? { closedAt: mergedAt, repoSlug: access.repoFullName }
        : undefined;
      return requests.request({
        ...target,
        confirmedMerge,
        inputs,
        reviewerId,
        grantId,
        credential: { id, channel },
        expiresAt: new Date(now + QUEUE_MS),
      });
    },
    async quote(access, target, span) {
      const prepared = await prepare(
        handle,
        route,
        mergedHeads,
        access,
        target,
        span,
      );
      if (!prepared.ok) {
        return { available: false, reason: prepared.error };
      }
      const { inputs, estimatedTokens } = prepared.value;
      const expiry = Date.now() + VALID_MS;
      const quoteId = sign(key, access, target, inputs, expiry);
      const estimate: Mutable<
        Extract<ExplanationEstimateResponse, { available: true }>
      > = {
        available: true,
        quoteId,
        expiresAt: new Date(expiry).toISOString(),
        inputTokens: estimatedTokens,
        maxOutputTokens: inputs.maxOutputTokens,
        route: inputs.route,
      };
      const calls = countExplanationRuns(inputs.parts);
      if (calls > 1) {
        estimate.calls = calls;
      }
      return estimate;
    },
  };
}
