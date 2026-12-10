// Who besides Operators may use the instance. The lists are read before each
// use, so a person an Operator removes is out on the next check, with no
// restart.
import type { LoadedInstancePolicy } from "generators/instance-policy";
import type {
  InstanceSettingsReader,
  InstanceSettingsReading,
} from "persistence";
import { InstanceConfigKeys } from "types/instance-config";
import { parseAllowedIds } from "./logic/allowed-lists";

export type AllowedAccess = NonNullable<LoadedInstancePolicy["allowedAccess"]>;

export interface AllowedAccessSource {
  /** The two lists in effect now. */
  read(): Promise<AllowedAccess>;
}

/** Lists that never change, for a composition with no Instance settings behind it. */
export function createFixedAllowedAccess(
  lists: AllowedAccess,
): AllowedAccessSource {
  return { read: () => Promise.resolve(lists) };
}

/** The lists the Instance settings hold, parsed once per reading. */
export function createSettingsAllowedAccess(
  reader: InstanceSettingsReader,
): AllowedAccessSource {
  const parsed = new WeakMap<InstanceSettingsReading, AllowedAccess>();

  return {
    async read() {
      const reading = await reader.read();
      const known = parsed.get(reading);
      if (known !== undefined) {
        return known;
      }
      const { entries } = reading;
      const lists: AllowedAccess = {
        users: parseAllowedIds(entries.get(InstanceConfigKeys.ALLOWED_USERS)),
        accounts: parseAllowedIds(
          entries.get(InstanceConfigKeys.ALLOWED_ACCOUNTS),
        ),
      };
      parsed.set(reading, lists);
      return lists;
    },
  };
}
