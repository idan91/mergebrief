// The instance's trigger conditions as the Instance settings hold them, read
// before each check, so a save reaches the next push with no restart.
import {
  readStoredTriggerConditions,
  type TriggerConditionsBlock,
} from "generators/trigger-conditions";
import type { Logger } from "logging";
import type {
  InstanceSettingsReader,
  InstanceSettingsReading,
} from "persistence";

export interface TriggerConditionsSource {
  /** The conditions in effect now; absent means none, so only a repository's own hold a push. */
  read(): Promise<TriggerConditionsBlock | undefined>;
}

/**
 * Parsed once per reading. A stored block that does not parse reads as no
 * conditions and logs its key once per reading, never the value.
 */
export function createSettingsTriggerConditions(
  reader: InstanceSettingsReader,
  log: Pick<Logger, "error">,
): TriggerConditionsSource {
  const parsed = new WeakMap<
    InstanceSettingsReading,
    TriggerConditionsBlock | undefined
  >();

  return {
    async read() {
      const reading = await reader.read();
      if (parsed.has(reading)) {
        return parsed.get(reading);
      }
      const stored = readStoredTriggerConditions(reading.settings);
      for (const key of stored.unreadableKeys) {
        log.error(
          "instance settings: the stored trigger conditions do not parse, so none apply",
          { key },
        );
      }
      parsed.set(reading, stored.block);
      return stored.block;
    },
  };
}
