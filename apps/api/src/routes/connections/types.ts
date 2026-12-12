import type { LoadedInstanceConfig } from "generators/instance-config";
import type { SettingsPassphrase } from "../../instance-settings/settings-passphrase";
import type { ValueOf } from "types/utils";
import type { AuthRouteDeps } from "../auth/session/types";

/** What a Connection write did, as the audit row's `change` records it. */
export const ConnectionChanges = {
  /** A secret saved for a type that had none in use. */
  CONNECTED: "connected",
  /** A secret saved for a type that had one in use. */
  REPLACED: "replaced",
  REMOVED: "removed",
} as const;
export type ConnectionChange = ValueOf<typeof ConnectionChanges>;

export const RemoveConnectionFailures = {
  /** The type holds no secret in use, waiting or refused. */
  NOTHING_TO_REMOVE: "nothing-to-remove",
} as const;
export type RemoveConnectionFailure = ValueOf<typeof RemoveConnectionFailures>;

export interface ConnectionsRouteDeps extends AuthRouteDeps {
  /** The clock a write's sign-in age is judged on; omitted = the wall clock. */
  readonly now?: () => Date;
  /** `SETTINGS_PASSPHRASE`; omitted, no write asks for one. */
  readonly settingsPassphrase?: SettingsPassphrase | undefined;
  /** The file's generator block names where a key is sent; omitted = each provider's own host. */
  readonly instanceConfig?: LoadedInstanceConfig;
  /** The env var NAME a saved secret is sealed under; omitted = the default name. */
  readonly settingsKeyRef?: string;
}
