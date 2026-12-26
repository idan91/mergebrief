import type { EffectiveCombinedPolicy } from "brief-core/combined-policy";
import type {
  AppDatabase,
  BriefRow,
  HistoryTarget,
  InstanceSettingsReader,
  ObservationIdentity,
} from "persistence";
import type { PullRequestAccess } from "../../../../access/types";
export interface CombinedServices {
  canReadDiscussion?(
    access: PullRequestAccess,
    target: HistoryTarget,
    source: ObservationIdentity,
  ): Promise<boolean>;
}

export interface CombinedRouteDeps {
  readonly handle: AppDatabase;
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
