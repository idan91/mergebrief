import type { LoadedInstanceConfig } from "generators/instance-config";
import type { SettingsPassphrase } from "../../instance-settings/settings-passphrase";
import type { AuthRouteDeps } from "../auth/session/types";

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
