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
  readonly result?: CombinedResult;
  readonly limitation?: string;
}

export interface CombinedHistoryResponse {
  readonly results: readonly CombinedResultSummary[];
}

export interface CombinedEvidenceResponse extends Omit<CombinedResult, "id"> {
  readonly resultId: string;
}
