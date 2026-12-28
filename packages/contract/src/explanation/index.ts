import type {
  ExplanationAttemptState,
  ExplanationRequestDisposition,
} from "types/explanation";
import type {
  ExplanationResult,
  ExplanationResultSummary,
  ExplanationViewState,
} from "./types";
export {
  ExplanationViewStates,
  type ExplanationViewState,
  type ExplanationSource,
  type ExplanationResultSummary,
  type ExplanationResult,
} from "./types";

export interface ExplanationResponse {
  readonly state: ExplanationViewState;
  readonly enabled: boolean;
  readonly canRequest: boolean;
  /** Explanations are off for every repository, so an Operator could turn them on. */
  readonly offForInstance?: boolean;
  /** The worker may still queue this Brief's automatic explanation: read again soon. */
  readonly awaitsAutomatic?: boolean;
  readonly result?: ExplanationResult;
  /** The newest saved explanation when the state is `historical`. */
  readonly outdatedResult?: ExplanationResult;
  readonly attempt?: ExplanationAttemptResponse;
  readonly limitation?: string;
}

export interface ExplanationHistoryResponse {
  readonly results: readonly ExplanationResultSummary[];
}

export interface ExplanationEvidenceResponse extends Omit<
  ExplanationResult,
  "id"
> {
  readonly resultId: string;
}

export type ExplanationEstimateResponse =
  | { readonly available: false; readonly reason: string }
  | {
      readonly available: true;
      readonly quoteId: string;
      readonly expiresAt: string;
      /** Over every call but the last of several, whose size the others decide. */
      readonly inputTokens: number;
      /** Of each call. */
      readonly maxOutputTokens: number;
      /** The model calls it takes, each one run of the daily cap. Absent for one. */
      readonly calls?: number;
      readonly route?: {
        readonly provider: string;
        readonly model: string;
        readonly effort: string;
      };
    };

export interface ExplanationAttemptResponse {
  readonly id: string;
  readonly state: ExplanationAttemptState;
  readonly startedAt: string;
  readonly disposition?: ExplanationRequestDisposition;
  readonly elapsedMs?: number;
  readonly reason?: string;
}

export interface RequestExplanationBody {
  readonly quoteId: string;
}
