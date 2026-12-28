import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { countExplanationRuns } from "brief-core/explanation-policy";
import type { ExplanationEstimateResponse } from "contract";
import { isPermanentGitHubError, type GitHubCallFailure } from "github";
import {
  createExplanationRequests,
  ExplanationOrigins,
  prepareExplanation,
  type AppDatabase,
  type ExplanationRoute,
  type ExplanationInputs,
  type HistoryTarget,
  type LiveReadFacts,
} from "persistence";
import { PrStates } from "types/pull-requests";
import type { Mutable, Result } from "types/utils";
import {
  AccessFootings,
  type PullRequestAccess,
} from "../../../../access/types";
import { FailureKinds } from "../../../../shared-errors/failures";
import { shapeLiveReadFacts } from "../../../live-read";
import { checkViewerCredential } from "../../logic/dead-credential";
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
  let facts: LiveReadFacts | undefined;
  let unavailable: GitHubCallFailure | undefined;
  let refused = false;

  function checkComparison<Value>(result: Result<Value, GitHubCallFailure>) {
    const checked = checkViewerCredential(result);
    const transient = !checked.ok && !isPermanentGitHubError(checked.error);
    if (transient) {
      unavailable = checked.error;
    }
    return checked;
  }

  const prepared = await prepareExplanation(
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
    {
      async fetchPullRequest(prNumber) {
        const readAt = new Date();
        const live = merged
          ? await confirmMergedRevision(mergedHeads, access, span, reader)
          : await reader.fetchPullRequest(prNumber).then(checkComparison);
        if (!live.ok) {
          if ("refused" in live.error) {
            unavailable = live.error.unavailable;
            refused = live.error.refused;
          }
          return live;
        }
        if (live.value.merged) {
          facts = shapeLiveReadFacts(live.value, readAt);
        }
        return live;
      },
      fetchCheckedCompareDiff: (refs) =>
        reader.fetchCheckedCompareDiff(refs).then(checkComparison),
      fetchMergeBase: (refs) =>
        reader.fetchMergeBase(refs).then(checkComparison),
      fetchRepoFile: (file) =>
        reader.fetchRepoFile(file).then(checkViewerCredential),
    },
    route,
  );
  if (!prepared.ok) {
    if (unavailable) {
      return {
        ok: false,
        error: {
          kind: FailureKinds.GITHUB_DENIED,
          phase: "resolve",
          error: unavailable,
        },
      } as const;
    }
    if (refused) {
      return { ok: false, error: "stale" } as const;
    }
    return prepared;
  }
  const baseline = { rowVersion: access.row.rowVersion };
  const confirmedMerge = facts ? { facts, baseline } : undefined;
  return { ...prepared, confirmedMerge };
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
        if (typeof prepared.error !== "string") {
          return { ok: false, error: prepared.error };
        }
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
      const { confirmedMerge } = prepared;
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
        const reason =
          typeof prepared.error === "string" ? prepared.error : "unavailable";
        return { available: false, reason };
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
