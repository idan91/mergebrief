// The update check's switch as an Instance setting: whether the api fetches
// the release manifest. Only the api reads it, before each fetch.
import type { LoadedInstancePolicy } from "generators/instance-policy";
import type { SettingValue } from "persistence";
import {
  InstanceConfigKeys,
  type InstanceConfigKey,
} from "types/instance-config";
import { z } from "zod/v4";

export interface StoredUpdateCheckReading {
  readonly enabled: boolean;
  /** The stored value did not parse and read as on, the file's default, for the reader to log. */
  readonly unreadable: boolean;
}

/** On or off; nothing else is a value of the switch. */
export const updateCheckSwitchSchema = z.boolean();

/** The switch from one settings reading: no row, or one that does not parse, reads as on. */
export function readStoredUpdateCheck(
  settings: ReadonlyMap<string, unknown>,
): StoredUpdateCheckReading {
  if (!settings.has(InstanceConfigKeys.UPDATE_CHECK)) {
    return { enabled: true, unreadable: false };
  }
  const parsed = updateCheckSwitchSchema.safeParse(
    settings.get(InstanceConfigKeys.UPDATE_CHECK),
  );
  return parsed.success
    ? { enabled: parsed.data, unreadable: false }
    : { enabled: true, unreadable: true };
}

/** The first-boot copy of the file's `updateCheck.enabled`, on when the file leaves it out. */
export function listUpdateCheckSeeds(
  block: LoadedInstancePolicy["updateCheck"],
): readonly (readonly [key: InstanceConfigKey, value: SettingValue])[] {
  return [[InstanceConfigKeys.UPDATE_CHECK, block.enabled]];
}
