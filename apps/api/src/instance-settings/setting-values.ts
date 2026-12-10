// The daily cap and the draft wait, read from the Instance settings before
// each use, so a save reaches the next read with no restart.
import type { Logger } from "logging";
import {
  readSettingValues,
  type InstanceSettingsReader,
  type InstanceSettingsReading,
  type SettingValues,
} from "persistence";

/** Both values, with the revision of the reading they came from. */
export interface SettingValuesReading extends SettingValues {
  readonly revision: bigint;
}

export interface SettingValuesSource {
  /** Both values in effect now. */
  read(): Promise<SettingValuesReading>;
}

/**
 * The values the Instance settings hold, parsed once per reading. A value
 * that does not parse reads as its default and logs its key once per reading,
 * never the value.
 */
export function createSettingsSettingValues(
  reader: InstanceSettingsReader,
  log: Logger,
): SettingValuesSource {
  const parsed = new WeakMap<InstanceSettingsReading, SettingValuesReading>();

  return {
    async read() {
      const reading = await reader.read();
      const known = parsed.get(reading);
      if (known !== undefined) {
        return known;
      }
      const { values, unreadableKeys } = readSettingValues(reading.settings);
      for (const key of unreadableKeys) {
        log.error(
          "instance settings: a stored value does not parse, so its built-in default applies",
          { key },
        );
      }
      const answer = { ...values, revision: reading.revision };
      parsed.set(reading, answer);
      return answer;
    },
  };
}
