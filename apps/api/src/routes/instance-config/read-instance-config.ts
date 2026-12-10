import type { InstanceConfigView } from "contract";
import type { LoadedInstanceConfig } from "generators/instance-config";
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
}

/**
 * Every Instance config key with its value in effect and where it lives,
 * group by group. No credential's value is read: a credential names its
 * variable.
 */
export function readInstanceConfig(
  deps: ReadInstanceConfigDeps,
): InstanceConfigView {
  const { policy, config, fileKeys } = deps.instanceConfig;
  const context: KeyContext = { fileKeys };
  return {
    keys: [
      ...describeOverviewKeys(context, policy),
      ...describeAccessKeys(context, policy),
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
