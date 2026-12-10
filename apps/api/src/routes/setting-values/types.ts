import type { SettingsPassphrase } from "../../instance-settings/settings-passphrase";
import type { AuthRouteDeps } from "../auth/session/types";

export interface SettingValuesRouteDeps extends AuthRouteDeps {
  /** The clock a save's sign-in age is judged on; omitted = the wall clock. */
  readonly now?: () => Date;
  /** `SETTINGS_PASSPHRASE`; omitted, no save asks for one. */
  readonly settingsPassphrase?: SettingsPassphrase | undefined;
}
