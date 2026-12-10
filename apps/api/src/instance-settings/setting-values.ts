// The single values the Instance settings hold: the daily cap, the draft
// wait and the generator's, with the provider key variables the worker read
// for the last time. Read before each use, so a save reaches the next read
// with no restart.
import {
  readGeneratorSettings,
  type GeneratorSettings,
} from "generators/generator-settings";
import type { Logger } from "logging";
import {
  ENV_KEYS_READ_SETTING_KEY,
  readSettingValues,
  type InstanceSettingsReader,
  type InstanceSettingsReading,
  type SettingValues,
} from "persistence";

/** Every value, with the revision of the reading they came from. */
export interface SettingValuesReading extends SettingValues {
  readonly revision: bigint;
  /** The generator's stored values; one left unset is absent. */
  readonly generator: GeneratorSettings;
  /** The Connection types whose key variable the worker read for the last time: a Connection holds that key now, or nothing does. */
  readonly keyVariablesRead: ReadonlySet<string>;
}

export interface SettingValuesSource {
  /** Every value in effect now. */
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
      const generator = readGeneratorSettings(reading.settings);
      for (const key of [...unreadableKeys, ...generator.unreadableKeys]) {
        log.error(
          "instance settings: a stored value does not parse, so its built-in default applies",
          { key },
        );
      }
      const answer: SettingValuesReading = {
        ...values,
        revision: reading.revision,
        generator: generator.values,
        keyVariablesRead: new Set(
          reading.entries
            .get(ENV_KEYS_READ_SETTING_KEY)
            ?.map((entry) => entry.entryKey),
        ),
      };
      parsed.set(reading, answer);
      return answer;
    },
  };
}
