// The config-file lines the api names at boot as no longer read, the same
// lines the worker names: a line that names a Connection's variable once the
// worker read that type, and a provider or model the stored one replaced.
import {
  isGeneratorRowUnreadable,
  readGeneratorSettings,
} from "generators/generator-settings";
import type { LoadedInstanceConfig } from "generators/instance-config";
import {
  describeLeftoverLines,
  describeOtherGeneratorLines,
} from "generators/leftover-lines";
import type { Logger } from "logging";
import {
  ENV_KEYS_READ_SETTING_KEY,
  LIVE_STATES,
  type ConnectionStore,
  type InstanceSettingsStore,
} from "persistence";

export interface LeftoverLineSources {
  readonly settings: Pick<InstanceSettingsStore, "read">;
  readonly connections: Pick<ConnectionStore, "list">;
}

/** Logs each line once; reads the settings and the Connections' states, never a secret. */
export async function warnAboutLeftoverLines(
  sources: LeftoverLineSources,
  file: LoadedInstanceConfig,
  log: Pick<Logger, "warn">,
): Promise<void> {
  const reading = await sources.settings.read();
  const readEntries = reading.entries.get(ENV_KEYS_READ_SETTING_KEY) ?? [];
  const rows = await sources.connections.list();
  const live = rows.filter((row) => LIVE_STATES.includes(row.state));
  const lines = describeLeftoverLines(file.fileKeys, file.config.generator, {
    readTypes: new Set(readEntries.map((entry) => entry.entryKey)),
    liveTypes: new Set(live.map((row) => row.type)),
  });
  const generator = readGeneratorSettings(reading.settings);
  if (!isGeneratorRowUnreadable(generator)) {
    lines.push(
      ...describeOtherGeneratorLines(
        file.fileKeys,
        file.config.generator,
        generator.values,
      ),
    );
  }
  for (const line of lines) {
    log.warn(`api composition: ${line}`);
  }
}
