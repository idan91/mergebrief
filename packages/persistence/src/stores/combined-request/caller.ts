import { and, eq, isNull } from "drizzle-orm";
import { combinedAttempt } from "../../schema/combined";
import {
  CombinedOrigins,
  type CombinedOrigin,
  type ReviewerId,
} from "../../types";
import {
  INPUT_VERSION,
  StoredAutomaticSchema,
  StoredReviewerSchema,
} from "./schemas";
import type {
  AttributedCombinedRequest,
  CombinedCaller,
  StoredCombinedRequest,
} from "./types";

type StoredRequest = Pick<
  StoredCombinedRequest,
  "caller" | "sourceIds" | "inputs" | "expiresAt"
>;

interface StoredRow {
  readonly origin: CombinedOrigin;
  readonly reviewerId: ReviewerId | null;
  readonly inputs: string;
}

/** The columns decide the origin. A document of the other shape is unreadable. */
export function readStoredRequest(row: StoredRow): StoredRequest | undefined {
  const document: unknown = JSON.parse(row.inputs);
  if (row.origin === CombinedOrigins.AUTOMATIC) {
    const parsed = StoredAutomaticSchema.safeParse(document);
    if (!parsed.success || row.reviewerId !== null) {
      return undefined;
    }
    const { sourceIds, inputs, expiresAt } = parsed.data;
    const caller = { origin: CombinedOrigins.AUTOMATIC };
    return { caller, sourceIds, inputs, expiresAt: new Date(expiresAt) };
  }

  const parsed = StoredReviewerSchema.safeParse(document);
  if (!parsed.success || row.reviewerId === null) {
    return undefined;
  }
  const { sourceIds, inputs, expiresAt, grantId, credential } = parsed.data;
  const { reviewerId } = row;
  const origin = CombinedOrigins.REVIEWER;
  const caller = { origin, reviewerId, grantId, credential };
  return { caller, sourceIds, inputs, expiresAt: new Date(expiresAt) };
}

export function describeStoredRequest(
  request: AttributedCombinedRequest,
  sourceIds: readonly string[],
): StoredRow {
  const { caller, inputs, expiresAt } = request;
  const details = {
    sourceIds,
    version: INPUT_VERSION,
    inputs,
    expiresAt: expiresAt.toISOString(),
  };
  if (caller.origin === CombinedOrigins.AUTOMATIC) {
    return {
      origin: caller.origin,
      reviewerId: null,
      inputs: JSON.stringify(details),
    };
  }
  const { origin, reviewerId, grantId, credential } = caller;
  const document = {
    ...details,
    grantId: String(grantId),
    credential: { channel: credential.channel, id: String(credential.id) },
  };
  return { origin, reviewerId, inputs: JSON.stringify(document) };
}

export function matchesCaller(caller: CombinedCaller) {
  return and(
    eq(combinedAttempt.origin, caller.origin),
    caller.origin === CombinedOrigins.REVIEWER
      ? eq(combinedAttempt.reviewerId, caller.reviewerId)
      : isNull(combinedAttempt.reviewerId),
  );
}
