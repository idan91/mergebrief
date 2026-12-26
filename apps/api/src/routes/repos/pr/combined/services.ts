import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  createCombinedRequests,
  prepareCombined,
  type AppDatabase,
  type CombinedRoute,
  type CombinedInputs,
  type HistoryTarget,
} from "persistence";
import {
  AccessFootings,
  type PullRequestAccess,
} from "../../../../access/types";
import { parseOwnerAndName } from "../../utils";
import type { BriefQuery } from "../reads/schemas";
import type { CombinedServices } from "./types";

const VALID_MS = 300_000;
const KEY_BYTES = 32;
const TIME_DIGITS = 12;
const QUOTE_DIGITS = 64;

function sign(
  key: Buffer,
  access: PullRequestAccess,
  target: HistoryTarget,
  inputs: CombinedInputs,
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
  route: CombinedRoute,
  access: PullRequestAccess,
  target: HistoryTarget,
  span: BriefQuery,
) {
  const repo = parseOwnerAndName(access.repoFullName);
  if (!repo || access.footing !== AccessFootings.REVIEWER) {
    return { ok: false, error: "denied" } as const;
  }
  return prepareCombined(
    handle,
    {
      ...target,
      ctx: access.rowScope,
      repoId: access.repoId,
      prNumber: access.prNumber,
      reviewerId: access.session.reviewerId,
      baseSha: span.base,
      headSha: span.head,
    },
    access.github.forRepo(repo),
    route,
  );
}

export function createCombinedServices(
  handle: AppDatabase,
  route: CombinedRoute,
): CombinedServices {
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
        return { ok: false, error: "stale" };
      }
      const prepared = await prepare(handle, route, access, target, span);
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
        return { ok: false, error: "stale" };
      }
      const { id, channel, reviewerId, grantId } = access.session;
      const requests = createCombinedRequests(handle, access.rowScope, {
        consumerAvailable: true,
      });
      return requests.request({
        ...target,
        inputs,
        reviewerId,
        grantId,
        credential: { id, channel },
        expiresAt: new Date(expiry),
      });
    },
    async quote(access, target, span) {
      const prepared = await prepare(handle, route, access, target, span);
      if (!prepared.ok) {
        return { available: false, reason: prepared.error };
      }
      const { inputs } = prepared.value;
      if (!inputs.route) {
        return { available: false, reason: "unavailable" };
      }
      const expiry = Date.now() + VALID_MS;
      const quoteId = sign(key, access, target, inputs, expiry);
      const { inputTokens, maxOutputTokens, reservedMicros } = inputs;
      const result = {
        available: true as const,
        quoteId,
        expiresAt: new Date(expiry).toISOString(),
        inputTokens,
        maxOutputTokens,
        route: inputs.route,
      };
      return reservedMicros === undefined
        ? result
        : { ...result, reservedMicros };
    },
  };
}
