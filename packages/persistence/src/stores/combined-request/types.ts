import type { CombinedAttemptState, Result, ValueOf } from "types";
import type { CombinedRequestDisposition } from "types/combined";
import type { z } from "zod/v4";
import type {
  CombinedOrigins,
  GrantRowId,
  RepoId,
  ReviewerId,
} from "../../types";
import type {
  CheckSource,
  HistoryTarget,
  ObservationIdentity,
} from "../combined-history/types";
import type { ScopeContext } from "../scope-context";
import type { CombinedInputsSchema, CredentialSchema } from "./schemas";

export interface CombinedInputs extends Omit<
  z.input<typeof CombinedInputsSchema>,
  "sources"
> {
  readonly sources: readonly ObservationIdentity[];
}

interface ReviewerIdentity {
  readonly reviewerId: ReviewerId;
  readonly grantId: GrantRowId;
  readonly credential: z.output<typeof CredentialSchema>;
}

export interface ReviewerCaller extends ReviewerIdentity {
  readonly origin: typeof CombinedOrigins.REVIEWER;
}

/** The Operator's policy authorises it, so it carries no account of its own. */
export interface AutomaticCaller {
  readonly origin: typeof CombinedOrigins.AUTOMATIC;
}

export type CombinedCaller = ReviewerCaller | AutomaticCaller;

export interface CombinedRequestDetails extends HistoryTarget {
  readonly inputs: CombinedInputs;
  readonly expiresAt: Date;
}

/** What a reviewer's request states. It has no way to name another origin. */
export interface CombinedRequestInput
  extends CombinedRequestDetails, ReviewerIdentity {}

export interface AttributedCombinedRequest extends CombinedRequestDetails {
  readonly caller: CombinedCaller;
}

export const CombinedRequestErrors = {
  DISABLED: "disabled",
  INVALID: "invalid",
  STALE: "stale",
  DENIED: "denied",
} as const;
export type CombinedRequestError = ValueOf<typeof CombinedRequestErrors>;

export interface CombinedStatus {
  readonly id: bigint;
  readonly state: CombinedAttemptState;
  readonly finishedAt?: Date;
  readonly reason?: string;
  readonly startedAt: Date;
}

export interface CombinedReceipt extends CombinedStatus {
  readonly disposition: CombinedRequestDisposition;
}

export type CombinedRequestResult = Result<
  CombinedReceipt,
  CombinedRequestError
>;

export interface StoredCombinedRequest
  extends AttributedCombinedRequest, CombinedStatus {
  readonly ctx: ScopeContext;
  readonly repoId: RepoId;
  readonly repoSlug: string | undefined;
  readonly prNumber: number;
  readonly sourceIds: readonly string[];
  readonly requestKey: string;
}

export interface CombinedRequests {
  read(id: bigint): Promise<StoredCombinedRequest | undefined>;
  status(
    target: HistoryTarget,
    id: bigint | { briefDigest: string },
    check: CheckSource,
  ): Promise<CombinedStatus | undefined>;
  request(input: CombinedRequestInput): Promise<CombinedRequestResult>;
}

export interface CombinedQueueOptions {
  readonly consumerAvailable: boolean;
}
