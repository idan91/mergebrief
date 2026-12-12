import type { InstanceConfigView } from "contract";
import type { LoadedInstanceConfig } from "generators/instance-config";
import type { AllowedAccessSource } from "../../instance-settings/allowed-access";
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
  /** Whether `SETTINGS_PASSPHRASE` is set; the value never reaches the read. */
  readonly hasSettingsPassphrase: boolean;
}

/**
 * Every Instance config key with its value in effect and where it lives,
 * group by group: the file, the built-in default, or the database for a key
 * that moved to Instance settings. No credential's value is read: a
 * credential names its variable.
 */
export async function readInstanceConfig(
  deps: ReadInstanceConfigDeps,
): Promise<InstanceConfigView> {
  const { policy, config, fileKeys } = deps.instanceConfig;
  const context: KeyContext = { fileKeys };
  const allowed = await deps.allowedAccess.read();
  return {
    keys: [
      ...describeOverviewKeys(context, policy),
      ...describeAccessKeys(
        context,
        policy,
        allowed,
        deps.hasSettingsPassphrase,
      ),
      ...describeGeneratorKeys(context, config.generator),
      ...describeTriggerKeys(
        context,
        config.triggerConditions,
        policy.draftPolicy.debounceSeconds,
      ),
      ...describeCredentialKeys(context, config),
      ...describeTrackerKeys(context, config),
      ...describeLinkFetchKeys(context, config),
      ...describeDataKeys(context, policy, config.retention),
    ],
  };
}
