// What the api does with the Instance settings before it serves: the one
// copy of each moved key out of the config file, the line that names a key
// the file still sets, and the reader every later use goes through.
import {
  listGeneratorSeeds,
  listUnreadableGeneratorKeys,
} from "generators/generator-settings";
import type { LoadedInstanceConfig } from "generators/instance-config";
import { listLinkFetchSeeds } from "generators/link-fetch";
import { listTrackerSeeds } from "generators/stored-trackers";
import { listJiraLinkHostSeeds } from "generators/tracker-connections";
import { listTriggerConditionSeeds } from "generators/trigger-conditions";
import type { Logger } from "logging";
import {
  createConnectionStore,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  listRetentionSeeds,
  seedSettingValues,
  type AppDatabase,
} from "persistence";
import { InstanceConfigKeys } from "types/instance-config";
import { namesAnyone } from "../access/instance-access";
import {
  createSettingsAllowedAccess,
  type AllowedAccessSource,
} from "./allowed-access";
import { listAttachmentLimitSeeds } from "./attachment-limits";
import { warnAboutLeftoverLines } from "./leftover-lines";
import { toAllowedSeed } from "./logic/allowed-lists";
import {
  createSettingsSettingValues,
  type SettingValuesSource,
} from "./setting-values";
import { listUpdateCheckSeeds } from "./update-check-switch";

export interface OpenedInstanceSettings {
  /** Who besides Operators may use the instance, read from the settings before each use. */
  readonly allowedAccess: AllowedAccessSource;
  /** The single values (the daily cap, the draft wait, the generator's, the attachment limits, retention, the update check and the rest), read from the settings before each use. */
  readonly settingValues: SettingValuesSource;
}

/**
 * Copies each moved key from the config file into the Instance settings on
 * the first boot that finds no setting for it, an empty list included, so
 * the file is read for that key once and never again. Every moved key the
 * file still sets is named in a warning, a Connection's variable line once
 * the worker read it.
 */
export async function openInstanceSettings(
  handle: AppDatabase,
  file: LoadedInstanceConfig,
  log: Logger,
): Promise<OpenedInstanceSettings> {
  const store = createInstanceSettingsStore(handle);
  const allowed = file.policy.allowedAccess;
  const copied = await store.seedLists([
    toAllowedSeed(
      InstanceConfigKeys.ALLOWED_USERS,
      allowed?.users ?? new Set(),
    ),
    toAllowedSeed(
      InstanceConfigKeys.ALLOWED_ACCOUNTS,
      allowed?.accounts ?? new Set(),
    ),
  ]);
  if (copied.length > 0) {
    log.info(
      "instance settings: copied from the config file on this first boot",
      { keys: copied },
    );
  }
  const linkFetch = listLinkFetchSeeds(file.config.linkFetch);
  await seedSettingValues(
    handle,
    {
      maxGenerationsPerDay: file.policy.spendPolicy.maxGenerationsPerDay,
      debounceSeconds: file.policy.draftPolicy.debounceSeconds,
    },
    log,
    {
      seeds: [
        ...listGeneratorSeeds(file.config.generator),
        ...listTriggerConditionSeeds(file.config.triggerConditions),
        ...linkFetch.values,
        ...listJiraLinkHostSeeds(file.config.contextSources),
        ...listRetentionSeeds(file.config.retention),
        ...listAttachmentLimitSeeds(file.policy.attachments),
        ...listUpdateCheckSeeds(file.policy.updateCheck),
      ],
      // An unreadable trigger conditions or link fetching row reads narrower
      // rather than taking a default, so its reader logs it, not this line.
      listUnreadableKeys: listUnreadableGeneratorKeys,
    },
  );
  // After the mode: an allowlist whose hosts a stopped boot never copied
  // reads as off, never wider. The trackers go with them; `siblingRepos`
  // stays the file's.
  const copiedLists = await store.seedLists([
    linkFetch.hosts,
    listTrackerSeeds(file.config.trackers),
  ]);
  if (copiedLists.length > 0) {
    log.info(
      "instance settings: copied from the config file on this first boot",
      { keys: copiedLists },
    );
  }
  await warnAboutLeftoverLines(
    { settings: store, connections: createConnectionStore(handle) },
    file,
    log,
  );

  const reader = createInstanceSettingsReader(store);
  const allowedAccess = createSettingsAllowedAccess(reader);
  const settingValues = createSettingsSettingValues(reader, log);
  const { operatorIds } = file.policy;
  if (!(await namesAnyone({ operatorIds, allowedAccess }))) {
    log.error(
      "api composition: the instance names nobody; put your GitHub user id under operators in mergebrief.config.yaml, or in the file MERGEBRIEF_CONFIG names. Every sign-in and new brief is refused until then",
    );
  }
  return { allowedAccess, settingValues };
}
