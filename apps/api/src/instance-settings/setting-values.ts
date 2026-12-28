// The single values the Instance settings hold: the daily cap, the draft
// wait, the generator's, the instance's trigger conditions, link fetching,
// the Jira site's link hosts, the trackers, the attachment limits, the two
// retention windows, the update check's switch and the high-level
// explanation's mode, with the provider key variables the worker read for the last time. Read before each use, so a
// save reaches the next read with no restart.
import {
  ExplanationModes,
  readExplanationPolicy,
} from "brief-core/explanation-policy";
import type { AttachmentLimitsForm } from "contract";
import {
  GENERATOR_SETTING_KEY,
  isGeneratorRowUnreadable,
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
  readStoredRetention,
  type InstanceSettingsReader,
  type InstanceSettingsReading,
  type SettingValues,
  type StoredRetention,
} from "persistence";
import { InstanceConfigKeys } from "types/instance-config";
import type { LinkFetchPolicy } from "types/link-fetch";
import type { Mutable } from "types/utils";
import { readStoredAttachmentLimits } from "./attachment-limits";
import { readStoredUpdateCheck } from "./update-check-switch";

/** Every value, with the revision of the reading they came from. */
export interface InstanceSettingValues extends SettingValues {
  readonly revision: bigint;
  /** The generator's stored values; one left unset is absent. */
  readonly generator: GeneratorSettings;
  /** The stored provider, model and effort row does not parse: the worker refuses every run, and `generator`'s provider is no choice. */
  readonly isGeneratorUnreadable: boolean;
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
  /** The four attachment limits in the file's units; a stored value that does not parse reads as its default. */
  readonly attachmentLimits: AttachmentLimitsForm;
  /** The two retention windows as the worker's purges read them: a stored value that does not parse reads as forever. */
  readonly retention: StoredRetention;
  /** Whether the api fetches the release manifest; a stored value that does not parse reads as on. */
  readonly updateCheckEnabled: boolean;
  /** Whether every brief of an installation's repository gets a high-level explanation, as the worker reads it. */
  readonly explainsEveryBrief: (repoId: string) => boolean;
}

export interface SettingValuesSource {
  /** Every value in effect now. */
  read(): Promise<InstanceSettingValues>;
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
  const parsed = new WeakMap<InstanceSettingsReading, InstanceSettingValues>();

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
      const attachments = readStoredAttachmentLimits(reading.settings);
      const retention = readStoredRetention(reading.settings);
      const updateCheck = readStoredUpdateCheck(reading.settings);
      if (jiraLinkHosts.unreadable) {
        log.error(
          "instance settings: the stored Jira link hosts do not parse, so no other host's link counts as the site's",
          { key: InstanceConfigKeys.JIRA_LINK_HOSTS },
        );
      }
      const isGeneratorUnreadable = isGeneratorRowUnreadable(generator);
      if (isGeneratorUnreadable) {
        log.error(
          "instance settings: the stored provider, model and effort do not parse, so the worker refuses every run until the provider is chosen again",
          { key: GENERATOR_SETTING_KEY },
        );
      }
      for (const key of [
        ...unreadableKeys,
        ...generator.unreadableKeys.filter(
          (unreadable) => unreadable !== GENERATOR_SETTING_KEY,
        ),
        ...attachments.unreadableKeys,
      ]) {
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
      for (const key of retention.unreadableKeys) {
        log.error(
          "instance settings: a stored retention window does not parse, so it reads as forever and the purge deletes nothing under it",
          { key },
        );
      }
      if (updateCheck.unreadable) {
        log.error(
          "instance settings: the stored update check switch does not parse, so the check stays on",
          { key: InstanceConfigKeys.UPDATE_CHECK },
        );
      }
      const answer: Mutable<InstanceSettingValues> = {
        ...values,
        revision: reading.revision,
        generator: generator.values,
        isGeneratorUnreadable,
        linkFetch: linkFetch.policy,
        jiraLinkHosts: jiraLinkHosts.hosts,
        trackers: trackers.entries.map((entry) => entry.tracker),
        attachmentLimits: attachments.limits,
        retention: retention.retention,
        updateCheckEnabled: updateCheck.enabled,
        explainsEveryBrief: (repoId) => {
          const repository = { repoId, installed: true };
          const policy = readExplanationPolicy(reading.settings, repository);
          return policy?.mode === ExplanationModes.AUTOMATIC;
        },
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
