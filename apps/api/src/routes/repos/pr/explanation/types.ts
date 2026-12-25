import type { EffectiveExplanationPolicy } from "brief-core/explanation-policy";
import type { ExplanationEstimateResponse } from "contract";
import type {
  ExplanationRoute,
  AppDatabase,
  BriefRow,
  createExplanationRequests,
  HistoryTarget,
  InstanceSettingsReader,
} from "persistence";
import type { Result } from "types/utils";
import type { PullRequestAccess } from "../../../../access/types";
import type { BriefQuery } from "../reads/schemas";
import type { FreshRepositoryFailure } from "../../logic/fresh-repository";

type Requests = ReturnType<typeof createExplanationRequests>;
type Submission = Awaited<ReturnType<Requests["request"]>>;
type SubmissionFailure = Extract<Submission, { ok: false }>["error"];
export type RequestFailure = SubmissionFailure | FreshRepositoryFailure;
type Receipt = Extract<Submission, { ok: true }>["value"];
export type RequestResult = Result<Receipt, RequestFailure>;

export interface ExplanationServices {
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
  ): Promise<ExplanationEstimateResponse>;
}

export interface ExplanationRouteDeps {
  readonly handle: AppDatabase;
  readonly explanationRoute?: ExplanationRoute | undefined;
  readonly explanation?: ExplanationServices | undefined;
}

export interface ExplanationContext extends ExplanationRouteDeps {
  readonly settings: InstanceSettingsReader;
}

export interface ExplanationReading {
  readonly brief: BriefRow;
  readonly current: boolean;
  readonly canRequest: boolean;
  /** The worker explains this Brief without a reviewer asking. */
  readonly automatic: boolean;
  readonly target: HistoryTarget;
  readonly offForInstance: boolean;
  readonly policy: EffectiveExplanationPolicy | undefined;
}
