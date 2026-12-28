import type { ExplanationAttemptState, Result, ValueOf } from "types";
import type { ExplanationRequestDisposition } from "types/explanation";
import type { z } from "zod/v4";
import type {
  ExplanationOrigins,
  GrantRowId,
  RepoId,
  ReviewerId,
} from "../../types";
import type {
  CheckSource,
  HistoryTarget,
  ObservationIdentity,
} from "../explanation-history/types";
import type { LiveReadFacts, LiveReadBaseline } from "../live-read";
import type { ScopeContext } from "../scope-context";
import type { ExplanationInputsSchema, CredentialSchema } from "./schemas";

export interface ExplanationInputs extends Omit<
  z.input<typeof ExplanationInputsSchema>,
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
  readonly origin: typeof ExplanationOrigins.REVIEWER;
}

/** The Operator's policy authorises it, so it carries no account of its own. */
export interface AutomaticCaller {
  readonly origin: typeof ExplanationOrigins.AUTOMATIC;
}

export type ExplanationCaller = ReviewerCaller | AutomaticCaller;

export interface ExplanationRequestDetails extends HistoryTarget {
  readonly inputs: ExplanationInputs;
  readonly expiresAt: Date;
}

export interface ConfirmedExplanationMerge {
  readonly facts: LiveReadFacts;
  readonly baseline: LiveReadBaseline;
}

/** What a reviewer's request states. It has no way to name another origin. */
export interface ExplanationRequestInput
  extends ExplanationRequestDetails, ReviewerIdentity {
  readonly confirmedMerge?: ConfirmedExplanationMerge | undefined;
}

export interface CheckedExplanationRequest {
  readonly sourceIds: readonly string[];
  readonly merged: boolean;
  readonly repoSlug: string | undefined;
}

export interface AttributedExplanationRequest extends ExplanationRequestDetails {
  readonly caller: ExplanationCaller;
}

export const ExplanationRequestErrors = {
  DISABLED: "disabled",
  INVALID: "invalid",
  STALE: "stale",
  DENIED: "denied",
} as const;
export type ExplanationRequestError = ValueOf<typeof ExplanationRequestErrors>;

export interface ExplanationStatus {
  readonly id: bigint;
  readonly state: ExplanationAttemptState;
  readonly finishedAt?: Date;
  readonly reason?: string;
  readonly startedAt: Date;
}

export interface ExplanationReceipt extends ExplanationStatus {
  readonly disposition: ExplanationRequestDisposition;
}

export type ExplanationRequestResult = Result<
  ExplanationReceipt,
  ExplanationRequestError
>;

export interface StoredExplanationRequest
  extends AttributedExplanationRequest, ExplanationStatus {
  readonly ctx: ScopeContext;
  readonly repoId: RepoId;
  readonly repoSlug: string | undefined;
  readonly prNumber: number;
  readonly sourceIds: readonly string[];
  readonly requestKey: string;
}

export interface ExplanationRequests {
  read(id: bigint): Promise<StoredExplanationRequest | undefined>;
  status(
    target: HistoryTarget,
    id: bigint | { briefDigest: string; merged?: boolean },
    check: CheckSource,
  ): Promise<ExplanationStatus | undefined>;
  request(input: ExplanationRequestInput): Promise<ExplanationRequestResult>;
}

export interface ExplanationQueueOptions {
  readonly consumerAvailable: boolean;
}
