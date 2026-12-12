import type { ReviewerId } from "persistence";
import { isOperatorToken } from "../client/operator";
import {
  OperatorTokenReads,
  type OperatorToken,
  type OperatorTokenSource,
} from "../client/types";

function requireOperatorToken(token: string): OperatorToken {
  if (!isOperatorToken(token)) {
    throw new Error("a stub operator token must be non-empty");
  }
  return token;
}

/** A URL fallback token whose check found `ownerId` as its owner. */
export function stubOwnedOperatorToken(
  token: string,
  ownerId: ReviewerId,
): OperatorTokenSource {
  const owned = requireOperatorToken(token);
  return {
    openFor: async (reviewerId) =>
      reviewerId === ownerId
        ? { kind: OperatorTokenReads.OWNED, token: owned }
        : { kind: OperatorTokenReads.NOT_SERVED },
    reportRefused: () => undefined,
  };
}

/** A URL fallback token in use that no check has found an owner for yet. */
export function stubPendingOperatorToken(): OperatorTokenSource {
  return {
    openFor: async () => ({ kind: OperatorTokenReads.OWNER_PENDING }),
    reportRefused: () => undefined,
  };
}
