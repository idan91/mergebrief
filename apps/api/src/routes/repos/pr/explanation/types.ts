import type { EffectiveExplanationPolicy } from "brief-core/explanation-policy";
import type { GitHubCallFailure, PullRequestInfo } from "github";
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
import type { TtlCache } from "../../../ttl-cache";
import type { BriefQuery } from "../reads/schemas";
import type { FreshRepositoryFailure } from "../../logic/fresh-repository";

type Requests = ReturnType<typeof createExplanationRequests>;
type Submission = Awaited<ReturnType<Requests["request"]>>;
/** An estimate this process did not make, or one that no longer holds, is `expired`. */
export type RequestFailure =
  | FreshRepositoryFailure
  | Extract<Submission, { ok: false }>["error"]
  | "expired";
type Receipt = Extract<Submission, { ok: true }>["value"];
export type RequestResult = Result<Receipt, RequestFailure>;

export interface ExplanationServices {
  submit(
    access: PullRequestAccess,
    target: HistoryTarget,
    span: BriefQuery,
    quoteId: string,
  ): Promise<RequestResult>;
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

export type MergedExplanationHeads = TtlCache<
  | { readonly verified: false }
  | {
      readonly verified: true;
      readonly repoFullName: string;
      readonly headSha: string;
    }
>;

export type MergedExplanationRead = Result<
  PullRequestInfo,
  { readonly refused: boolean; readonly unavailable?: GitHubCallFailure }
>;

export interface MergedExplanationRevision {
  readonly row: PullRequestAccess["row"] | undefined;
  readonly unavailable?: GitHubCallFailure;
}

export interface ExplanationContext extends ExplanationRouteDeps {
  readonly settings: InstanceSettingsReader;
  readonly mergedHeads: MergedExplanationHeads;
}

export interface ExplanationBrief {
  readonly brief: BriefRow;
  readonly target: HistoryTarget;
  readonly policy: EffectiveExplanationPolicy | undefined;
  readonly offForInstance: boolean;
  readonly installed: boolean;
}

export interface ExplanationReading extends ExplanationBrief {
  readonly row: PullRequestAccess["row"];
  readonly current: boolean;
  readonly verificationFailure: GitHubCallFailure | undefined;
  readonly canRequest: boolean;
  /** The worker explains this Brief without a reviewer asking. */
  readonly automatic: boolean;
}
