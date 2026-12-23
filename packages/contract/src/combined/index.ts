import type {
  CombinedAttemptState,
  CombinedRequestDisposition,
} from "types/combined";
import type {
  CombinedResult,
  CombinedResultSummary,
  CombinedViewState,
} from "./types";
export {
  CombinedViewStates,
  type CombinedViewState,
  type CombinedSource,
  type CombinedResultSummary,
  type CombinedResult,
} from "./types";

export interface CombinedResponse {
  readonly state: CombinedViewState;
  readonly enabled: boolean;
  readonly canRequest: boolean;
  /** Explanations are off for every repository, so an Operator could turn them on. */
  readonly offForInstance?: boolean;
  /** The worker may still queue this Brief's automatic explanation: read again soon. */
  readonly awaitsAutomatic?: boolean;
  readonly result?: CombinedResult;
  readonly attempt?: CombinedAttemptResponse;
  readonly limitation?: string;
}

export interface CombinedHistoryResponse {
  readonly results: readonly CombinedResultSummary[];
}

export interface CombinedEvidenceResponse extends Omit<CombinedResult, "id"> {
  readonly resultId: string;
}

export type CombinedEstimateResponse =
  | { readonly available: false; readonly reason: string }
  | {
      readonly available: true;
      readonly quoteId: string;
      readonly expiresAt: string;
      readonly inputTokens: number;
      readonly maxOutputTokens: number;
      readonly route?: {
        readonly provider: string;
        readonly model: string;
        readonly effort: string;
      };
    };

export interface CombinedAttemptResponse {
  readonly id: string;
  readonly state: CombinedAttemptState;
  readonly startedAt: string;
  readonly disposition?: CombinedRequestDisposition;
  readonly elapsedMs?: number;
  readonly reason?: string;
}

export interface RequestCombinedBody {
  readonly quoteId: string;
}
