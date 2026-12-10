import type {
  AppInstallationAccount,
  GitHubApiError,
  GitHubCallFailure,
} from "github";
import type { SettingValue } from "persistence";
import type { Result, ValueOf } from "types/utils";
import type { SettingsPassphrase } from "../../instance-settings/settings-passphrase";
import type { AuthRouteDeps } from "../auth/session/types";

/** The accounts the GitHub App is installed on, read on the App's own JWT. */
export type AppInstallationAccountsReader = () => Promise<
  Result<AppInstallationAccount[], GitHubApiError>
>;

export interface AllowedListsRouteDeps extends AuthRouteDeps {
  readonly listAppInstallationAccounts: AppInstallationAccountsReader;
  /** The clock a save's sign-in age is judged on; omitted = the wall clock. */
  readonly now?: () => Date;
  /** `SETTINGS_PASSPHRASE`; omitted, no save asks for one. */
  readonly settingsPassphrase?: SettingsPassphrase | undefined;
}

/** The two lists, named as the routes name them. */
export const AllowedListKinds = {
  USERS: "users",
  ACCOUNTS: "accounts",
} as const;
export type AllowedListKind = ValueOf<typeof AllowedListKinds>;

export const AllowedListFailureCodes = {
  /** The list already holds as many entries as it may. */
  LIST_FULL: "list-full",
  /** GitHub has no such person, the App is not installed on the account, or the list holds no such entry. */
  NOT_FOUND: "not-found",
  /** The person lookup, on the Operator's own token. */
  PERSON_LOOKUP_DENIED: "person-lookup-denied",
  /** The installations read, on the App's credential. */
  APP_READ_DENIED: "app-read-denied",
} as const;

export type AllowedListFailure =
  | { readonly code: typeof AllowedListFailureCodes.LIST_FULL }
  | { readonly code: typeof AllowedListFailureCodes.NOT_FOUND }
  | {
      readonly code: typeof AllowedListFailureCodes.PERSON_LOOKUP_DENIED;
      readonly error: GitHubCallFailure;
    }
  | {
      readonly code: typeof AllowedListFailureCodes.APP_READ_DENIED;
      readonly error: GitHubApiError;
    };

/** An entry ready to save: the GitHub id as its key, the login shown beside it. */
export interface NewAllowedEntry {
  readonly entryKey: string;
  readonly value: SettingValue;
  readonly login: string;
}
