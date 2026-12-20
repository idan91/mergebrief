import type { EffectiveCombinedPolicy } from "brief-core/combined-policy";
import type { CombinedEstimateResponse } from "contract";
import type {
  CombinedRoute,
  AppDatabase,
  BriefRow,
  HistoryTarget,
  InstanceSettingsReader,
  ObservationIdentity,
} from "persistence";
import type { PullRequestAccess } from "../../../../access/types";
import type { BriefQuery } from "../reads/schemas";
export interface CombinedServices {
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
  readonly target: HistoryTarget;
  readonly policy: EffectiveCombinedPolicy | undefined;
}
