import type { InstanceConfigView } from "contract";
import type { LoadedInstanceConfig } from "generators/instance-config";
import type { AllowedAccessSource } from "../../instance-settings/allowed-access";
import type { SettingValuesSource } from "../../instance-settings/setting-values";
import {
  describeCredentialKeys,
  describeLinkFetchKeys,
  describeTrackerKeys,
} from "./logic/connection-keys";
import { describeGeneratorKeys } from "./logic/generator-keys";
import {
  describeAccessKeys,
  describeDataKeys,
  describeOverviewKeys,
} from "./logic/policy-keys";
import { describeTriggerKeys } from "./logic/trigger-keys";
import type { KeyContext } from "./logic/values";

export interface ReadInstanceConfigDeps {
  readonly instanceConfig: LoadedInstanceConfig;
  /** The two `allowed` lists as the Instance settings hold them. */
  readonly allowedAccess: AllowedAccessSource;
  /** The daily cap, the draft wait and the generator's values as the Instance settings hold them. */
  readonly settingValues: SettingValuesSource;
  /** Whether `SETTINGS_PASSPHRASE` is set; the value never reaches the read. */
  readonly hasSettingsPassphrase: boolean;
}

/**
 * Every Instance config key with its value in effect and where it lives,
 * group by group: the file, the built-in default, or the database for a key
 * that moved to Instance settings. No credential's value is read: a
 * credential names its variable. The revision is the one every database
 * value was read at.
 */
export async function readInstanceConfig(
  deps: ReadInstanceConfigDeps,
): Promise<InstanceConfigView> {
  const { policy, config, fileKeys } = deps.instanceConfig;
  const context: KeyContext = { fileKeys };
  const allowed = await deps.allowedAccess.read();
  const values = await deps.settingValues.read();
  return {
    revision: String(values.revision),
    keys: [
      ...describeOverviewKeys(context, policy, values.dailyCap),
      ...describeAccessKeys(
        context,
        policy,
        allowed,
        deps.hasSettingsPassphrase,
      ),
      ...describeGeneratorKeys(context, values.generator, config.generator),
      ...describeTriggerKeys(
        context,
        config.triggerConditions,
        values.draftDebounceSeconds,
      ),
      ...describeCredentialKeys(context, config, values.generator.provider),
      ...describeTrackerKeys(context, config),
      ...describeLinkFetchKeys(context, config),
      ...describeDataKeys(context, policy, config.retention),
    ],
  };
}
