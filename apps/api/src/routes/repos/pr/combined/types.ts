import type { EffectiveCombinedPolicy } from "brief-core/combined-policy";
import type { CombinedEstimateResponse } from "contract";
import type {
  CombinedRoute,
  AppDatabase,
  BriefRow,
  createCombinedRequests,
  HistoryTarget,
  InstanceSettingsReader,
  ObservationIdentity,
} from "persistence";
import type { Result } from "types/utils";
import type { PullRequestAccess } from "../../../../access/types";
import type { BriefQuery } from "../reads/schemas";
import type { FreshRepositoryFailure } from "../../logic/fresh-repository";

type Requests = ReturnType<typeof createCombinedRequests>;
type Submission = Awaited<ReturnType<Requests["request"]>>;
type SubmissionFailure = Extract<Submission, { ok: false }>["error"];
export type RequestFailure = SubmissionFailure | FreshRepositoryFailure;
type Receipt = Extract<Submission, { ok: true }>["value"];
export type RequestResult = Result<Receipt, RequestFailure>;

export interface CombinedServices {
  submit(
    access: PullRequestAccess,
    target: HistoryTarget,
    span: BriefQuery,
    quoteId: string,
  ): Promise<Submission>;
  quote(
    access: PullRequestAccess,
    target: HistoryTarget,
    span: BriefQuery,
  ): Promise<CombinedEstimateResponse>;
  canReadDiscussion?(
    access: PullRequestAccess,
    target: HistoryTarget,
    source: ObservationIdentity,
  ): Promise<boolean>;
}

export interface CombinedRouteDeps {
  readonly handle: AppDatabase;
  readonly combinedRoute?: CombinedRoute | undefined;
  readonly combined?: CombinedServices | undefined;
}

export interface CombinedContext extends CombinedRouteDeps {
  readonly settings: InstanceSettingsReader;
}

export interface CombinedReading {
  readonly brief: BriefRow;
  readonly current: boolean;
  readonly canRequest: boolean;
  /** The worker explains this Brief without a reviewer asking. */
  readonly automatic: boolean;
  readonly target: HistoryTarget;
  readonly policy: EffectiveCombinedPolicy | undefined;
}
