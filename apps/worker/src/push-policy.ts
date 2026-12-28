// What a push's webhook checks before it starts a run, for a run that queues a
// head no webhook named. The settings are read before each use, so an account
// an Operator removes starts nothing more, with no restart.
import { readSettingValues, type InstanceSettingsReader } from "persistence";
import { InstanceConfigKeys } from "types/instance-config";

export interface PushPolicy {
  /** The account holding the repository is an Operator's or on `allowed.accounts`. */
  readonly accountListed: boolean;
  /** How long a briefed draft's push waits; absent runs it at the usual window. */
  readonly draftDebounceSeconds: number | undefined;
}

export interface PushPolicySource {
  /** An owner GitHub did not name is on no list. */
  read(repoOwnerId: bigint | undefined): Promise<PushPolicy>;
}

export function createSettingsPushPolicy(
  reader: InstanceSettingsReader,
  operatorIds: ReadonlySet<bigint>,
): PushPolicySource {
  return {
    async read(repoOwnerId) {
      const { settings, entries } = await reader.read();
      const { values } = readSettingValues(settings);

      const accounts = entries.get(InstanceConfigKeys.ALLOWED_ACCOUNTS) ?? [];
      const accountListed =
        repoOwnerId !== undefined &&
        (operatorIds.has(repoOwnerId) ||
          accounts.some(({ entryKey }) => entryKey === String(repoOwnerId)));

      return {
        accountListed,
        draftDebounceSeconds: values.draftDebounceSeconds ?? undefined,
      };
    },
  };
}
