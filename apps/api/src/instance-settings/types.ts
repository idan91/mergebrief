import type {
  InstanceSettingsStore,
  ReviewerId,
  SavedSetting,
  SettingChange,
  SettingSaveFailure,
} from "persistence";
import type { Result, ValueOf } from "types/utils";
import type { AuthChannel } from "../routes/auth/session/types";

/** Who is saving, as the request's credential shows them. */
export interface SettingSaver {
  readonly reviewerId: ReviewerId;
  readonly channel: AuthChannel;
  readonly isOperator: boolean;
  /**
   * When the browser session signed in with GitHub. Read only on the cookie
   * channel: an API token's principal carries the day the token was minted.
   */
  readonly signedInAt: Date;
}

/** One change an Operator made on the Instance tab, with the revision the page read. */
export interface OperatorSettingSave {
  readonly change: SettingChange;
  readonly readRevision: bigint;
  /**
   * What the entry a removal names stands for, such as a GitHub id, where
   * the route read it. The audit row records it; an add carries its own.
   */
  readonly removedEntryKey?: string;
}

export interface SaveSettingDeps {
  readonly store: InstanceSettingsStore;
  readonly now: () => Date;
}

/** Why the rules refused a save before the store saw it. */
export const SaveRuleFailures = {
  API_TOKEN: "api-token",
  NOT_OPERATOR: "not-operator",
  SIGN_IN_TOO_OLD: "sign-in-too-old",
} as const;
export type SaveRuleFailure = ValueOf<typeof SaveRuleFailures>;

export type SaveSettingFailure = SaveRuleFailure | SettingSaveFailure;

export type SaveSettingResult = Result<SavedSetting, SaveSettingFailure>;
