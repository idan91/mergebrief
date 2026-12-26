import { and, eq, isNull } from "drizzle-orm";
import { explanationAttempt } from "../../schema/explanation";
import {
  ExplanationOrigins,
  type ExplanationOrigin,
  type ReviewerId,
} from "../../types";
import {
  INPUT_VERSION,
  StoredAutomaticSchema,
  StoredReviewerSchema,
} from "./schemas";
import type {
  AttributedExplanationRequest,
  ExplanationCaller,
  StoredExplanationRequest,
} from "./types";

type StoredRequest = Pick<
  StoredExplanationRequest,
  "caller" | "sourceIds" | "inputs" | "expiresAt"
>;

interface StoredRow {
  readonly origin: ExplanationOrigin;
  readonly reviewerId: ReviewerId | null;
  readonly inputs: string;
}

/** The columns decide the origin. A document of the other shape is unreadable. */
export function readStoredRequest(row: StoredRow): StoredRequest | undefined {
  const document: unknown = JSON.parse(row.inputs);
  if (row.origin === ExplanationOrigins.AUTOMATIC) {
    const parsed = StoredAutomaticSchema.safeParse(document);
    if (!parsed.success || row.reviewerId !== null) {
      return undefined;
    }
    const { sourceIds, inputs, expiresAt } = parsed.data;
    const caller = { origin: ExplanationOrigins.AUTOMATIC };
    return { caller, sourceIds, inputs, expiresAt: new Date(expiresAt) };
  }

  const parsed = StoredReviewerSchema.safeParse(document);
  if (!parsed.success || row.reviewerId === null) {
    return undefined;
  }
  const { sourceIds, inputs, expiresAt, grantId, credential } = parsed.data;
  const { reviewerId } = row;
  const origin = ExplanationOrigins.REVIEWER;
  const caller = { origin, reviewerId, grantId, credential };
  return { caller, sourceIds, inputs, expiresAt: new Date(expiresAt) };
}

export function describeStoredRequest(
  request: AttributedExplanationRequest,
  sourceIds: readonly string[],
): StoredRow {
  const { caller, inputs, expiresAt } = request;
  const details = {
    sourceIds,
    version: INPUT_VERSION,
    inputs,
    expiresAt: expiresAt.toISOString(),
  };
  if (caller.origin === ExplanationOrigins.AUTOMATIC) {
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

export function matchesCaller(caller: ExplanationCaller) {
  return and(
    eq(explanationAttempt.origin, caller.origin),
    caller.origin === ExplanationOrigins.REVIEWER
      ? eq(explanationAttempt.reviewerId, caller.reviewerId)
      : isNull(explanationAttempt.reviewerId),
  );
}
