import type { InstanceConfigView } from "contract";
import { HARNESS_PROVIDERS } from "generators/generator-config";
import type { LoadedInstanceConfig } from "generators/instance-config";
import type { ConnectionStore } from "persistence";
import type { Provider } from "types/generator-config";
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
  /** The daily cap, the draft wait, the generator's values and the trigger conditions as the Instance settings hold them. */
  readonly settingValues: SettingValuesSource;
  /** Whether `SETTINGS_PASSPHRASE` is set; the value never reaches the read. */
  readonly hasSettingsPassphrase: boolean;
  /** The Connections, read through `list` only: no secret and no sealed text reaches this read. */
  readonly connections: Pick<ConnectionStore, "list">;
  /** The provider key variables this process's environment sets, by name. */
  readonly providerKeyVariables: ReadonlySet<string>;
  /** The generator providers this Instance can run, in picker order. */
  readonly generatorProviders: readonly Provider[];
}

/**
 * Every Instance config key with its value in effect and where it lives,
 * group by group: the file, the built-in default, or the database for a key
 * that moved to Instance settings. No credential's value is read: a
 * credential names its variable, and a provider key a Connection holds is
 * withheld. The revision is the one every Instance setting was read at.
 */
export async function readInstanceConfig(
  deps: ReadInstanceConfigDeps,
): Promise<InstanceConfigView> {
  const { policy, config, fileKeys } = deps.instanceConfig;
  const context: KeyContext = { fileKeys };
  const allowed = await deps.allowedAccess.read();
  const values = await deps.settingValues.read();
  const connections = await deps.connections.list();
  const runsCliProvider = deps.generatorProviders.some((provider) =>
    HARNESS_PROVIDERS.has(provider),
  );
  return {
    revision: String(values.revision),
    generatorProviders: deps.generatorProviders,
    keys: [
      ...describeOverviewKeys(context, policy, values),
      ...describeAccessKeys(
        context,
        policy,
        allowed,
        deps.hasSettingsPassphrase,
      ),
      ...describeGeneratorKeys(
        context,
        values.generator,
        config.generator,
        runsCliProvider,
        values.isGeneratorUnreadable,
      ),
      ...describeTriggerKeys(
        context,
        values.triggerConditions,
        values.draftDebounceSeconds,
      ),
      ...describeCredentialKeys(context, config, values.generator.provider, {
        connections,
        jiraLinkHosts: values.jiraLinkHosts,
        keyVariablesRead: values.keyVariablesRead,
        setVariables: deps.providerKeyVariables,
      }),
      ...describeTrackerKeys(context, config, values.trackers),
      ...describeLinkFetchKeys(context, values.linkFetch),
      ...describeDataKeys(context, policy, values),
    ],
  };
}
