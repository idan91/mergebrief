// The instance's trigger conditions as the Instance settings hold them, read
// before each check, so a save reaches the next push with no restart.
import {
  readStoredTriggerConditions,
  type StoredTriggerConditionsReading,
} from "generators/trigger-conditions";
import type { Logger } from "logging";
import type {
  InstanceSettingsReader,
  InstanceSettingsReading,
} from "persistence";
import { InstanceConfigKeys } from "types/instance-config";

export interface TriggerConditionsSource {
  /** The stored block now: a block, none, or unreadable, which holds every push. */
  read(): Promise<StoredTriggerConditionsReading>;
}

/**
 * Parsed once per reading. A stored block that does not parse reads as
 * unreadable and logs its key once per reading, never the value.
 */
export function createSettingsTriggerConditions(
  reader: InstanceSettingsReader,
  log: Pick<Logger, "error">,
): TriggerConditionsSource {
  const parsed = new WeakMap<
    InstanceSettingsReading,
    StoredTriggerConditionsReading
  >();

  return {
    async read() {
      const reading = await reader.read();
      const cached = parsed.get(reading);
      if (cached !== undefined) {
        return cached;
      }
      const stored = readStoredTriggerConditions(reading.settings);
      if (stored.unreadable) {
        log.error(
          "instance settings: the stored trigger conditions do not parse, so every push is held",
          { key: InstanceConfigKeys.TRIGGER_CONDITIONS },
        );
      }
      parsed.set(reading, stored);
      return stored;
    },
  };
}
