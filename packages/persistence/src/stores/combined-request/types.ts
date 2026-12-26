import type { CombinedAttemptState, Result, ValueOf } from "types";
import type { z } from "zod/v4";
import type { GrantRowId, RepoId, ReviewerId } from "../../types";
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

export interface CombinedRequestInput extends HistoryTarget {
  readonly reviewerId: ReviewerId;
  readonly grantId: GrantRowId;
  readonly credential: z.output<typeof CredentialSchema>;
  readonly inputs: CombinedInputs;
  readonly expiresAt: Date;
}

export const CombinedRequestErrors = {
  DISABLED: "disabled",
  INVALID: "invalid",
  STALE: "stale",
  DENIED: "denied",
} as const;
export type CombinedRequestError = ValueOf<typeof CombinedRequestErrors>;

export const CombinedRequestDispositions = {
  QUEUED: "queued",
  JOINED: "joined",
  REUSED: "reused",
} as const;
export type CombinedRequestDisposition = ValueOf<
  typeof CombinedRequestDispositions
>;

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
  extends CombinedRequestInput, CombinedStatus {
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
    id: bigint,
    check: CheckSource,
  ): Promise<CombinedStatus | undefined>;
  request(input: CombinedRequestInput): Promise<CombinedRequestResult>;
}

export interface CombinedQueueOptions {
  readonly consumerAvailable: boolean;
}
