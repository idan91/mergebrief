// The single values the Instance settings hold: the daily cap, the draft
// wait, the generator's, the instance's trigger conditions, link fetching,
// the Jira site's link hosts and the trackers, with the provider key
// variables the worker read for the last time. Read before each use, so a save reaches the next read with no
// restart.
import {
  readGeneratorSettings,
  type GeneratorSettings,
} from "generators/generator-settings";
import { readStoredLinkFetch } from "generators/link-fetch";
import { readStoredTrackers } from "generators/stored-trackers";
import { readStoredJiraLinkHosts } from "generators/tracker-connections";
import type { TrackerConfig } from "generators/trackers";
import {
  readStoredTriggerConditions,
  type TriggerConditionsBlock,
} from "generators/trigger-conditions";
import type { Logger } from "logging";
import {
  ENV_KEYS_READ_SETTING_KEY,
  readSettingValues,
  type InstanceSettingsReader,
  type InstanceSettingsReading,
  type SettingValues,
} from "persistence";
import { InstanceConfigKeys } from "types/instance-config";
import type { LinkFetchPolicy } from "types/link-fetch";
import type { Mutable } from "types/utils";

/** Every value, with the revision of the reading they came from. */
export interface SettingValuesReading extends SettingValues {
  readonly revision: bigint;
  /** The generator's stored values; one left unset is absent. */
  readonly generator: GeneratorSettings;
  /** The Connection types whose key variable the worker read for the last time: a Connection holds that key now, or nothing does. */
  readonly keyVariablesRead: ReadonlySet<string>;
  /** The instance's trigger conditions; absent when none are stored or the stored block does not parse. */
  readonly triggerConditions?: TriggerConditionsBlock;
  /** Link fetching as the worker reads it: off when a stored value does not parse. */
  readonly linkFetch: LinkFetchPolicy;
  /** The Jira site's link hosts as the worker reads them: none when the stored value does not parse. */
  readonly jiraLinkHosts: readonly string[];
  /** The trackers as the worker reads them: an entry that does not parse or clashes with another is left out. */
  readonly trackers: readonly TrackerConfig[];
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
      const triggers = readStoredTriggerConditions(reading.settings);
      const linkFetch = readStoredLinkFetch(reading);
      const jiraLinkHosts = readStoredJiraLinkHosts(reading.settings);
      const trackers = readStoredTrackers(reading.entries);
      for (const id of trackers.unreadableEntryIds) {
        log.error(
          "instance settings: a stored tracker entry does not parse or clashes with another, so no run reads it",
          { key: InstanceConfigKeys.TRACKERS, entryId: String(id) },
        );
      }
      if (jiraLinkHosts.unreadable) {
        log.error(
          "instance settings: the stored Jira link hosts do not parse, so no other host's link counts as the site's",
          { key: InstanceConfigKeys.JIRA_LINK_HOSTS },
        );
      }
      for (const key of [...unreadableKeys, ...generator.unreadableKeys]) {
        log.error(
          "instance settings: a stored value does not parse, so its built-in default applies",
          { key },
        );
      }
      if (triggers.unreadable) {
        log.error(
          "instance settings: the stored trigger conditions do not parse, so the worker holds every push",
          { key: InstanceConfigKeys.TRIGGER_CONDITIONS },
        );
      }
      for (const key of linkFetch.unreadableKeys) {
        log.error(
          "instance settings: a stored link fetching value does not parse, so the worker fetches no link",
          { key },
        );
      }
      const answer: Mutable<SettingValuesReading> = {
        ...values,
        revision: reading.revision,
        generator: generator.values,
        linkFetch: linkFetch.policy,
        jiraLinkHosts: jiraLinkHosts.hosts,
        trackers: trackers.entries.map((entry) => entry.tracker),
        keyVariablesRead: new Set(
          reading.entries
            .get(ENV_KEYS_READ_SETTING_KEY)
            ?.map((entry) => entry.entryKey),
        ),
      };
      if (!triggers.unreadable && triggers.block !== undefined) {
        answer.triggerConditions = triggers.block;
      }
      parsed.set(reading, answer);
      return answer;
    },
  };
}
