// The worker's first-boot copy of the config file into Instance settings,
// run once the schema is current and before the first settings reading.
import {
  listGeneratorSeeds,
  listUnreadableGeneratorKeys,
} from "generators/generator-settings";
import { DEFAULT_LINK_FETCH, listLinkFetchSeeds } from "generators/link-fetch";
import { listTrackerSeeds } from "generators/stored-trackers";
import { listJiraLinkHostSeeds } from "generators/tracker-connections";
import { listTriggerConditionSeeds } from "generators/trigger-conditions";
import type { Logger } from "logging";
import {
  createInstanceSettingsStore,
  listRetentionSeeds,
  seedSettingValues,
  type AppDatabase,
  type StoredRetention,
} from "persistence";
import type { WorkerConfig } from "./config";

/** No `retention` block: both purges keep their rows forever. */
const KEEP_FOREVER: StoredRetention = {
  pullRequestDays: null,
  auditDays: null,
};

/**
 * The file's values the copy reads; no `triggerConditions` is a file that
 * sets none, no `linkFetch` is one that keeps the built-in policy, no
 * `trackers` is one that names no board, no `retention` is one that
 * keeps rows forever, and no `contextSources` is one with no Jira link host.
 */
export interface FirstBootFile extends Pick<
  WorkerConfig,
  "fileSettingValues" | "generator"
> {
  readonly triggerConditions?: WorkerConfig["triggerConditions"];
  readonly linkFetch?: WorkerConfig["linkFetch"];
  readonly trackers?: WorkerConfig["trackers"];
  readonly retention?: WorkerConfig["retention"];
  readonly contextSources?: WorkerConfig["contextSources"];
}

/**
 * Copies each moved value with no row yet: the daily cap, the draft wait,
 * the generator's keys, the trigger conditions, link fetching's mode and
 * budget, the Jira link hosts and the two retention windows in one write,
 * then link fetching's hosts and the trackers. A key that has a row is left
 * as it is, so the file is read for a key exactly once.
 */
export async function seedInstanceSettings(
  handle: AppDatabase,
  file: FirstBootFile,
  log: Logger,
): Promise<void> {
  const linkFetch = listLinkFetchSeeds(file.linkFetch ?? DEFAULT_LINK_FETCH);
  await seedSettingValues(handle, file.fileSettingValues, log, {
    seeds: [
      ...listGeneratorSeeds(file.generator),
      ...listTriggerConditionSeeds(file.triggerConditions),
      ...linkFetch.values,
      ...listJiraLinkHostSeeds(file.contextSources ?? []),
      ...listRetentionSeeds(file.retention ?? KEEP_FOREVER),
    ],
    // An unreadable trigger conditions or link fetching row reads narrower
    // rather than taking a default, so its reader logs it, not this line.
    listUnreadableKeys: listUnreadableGeneratorKeys,
  });
  // After the mode: an allowlist whose hosts a stopped boot never copied
  // reads as off, never wider.
  const copied = await createInstanceSettingsStore(handle).seedLists([
    linkFetch.hosts,
    listTrackerSeeds(file.trackers ?? []),
  ]);
  if (copied.length > 0) {
    log.info(
      "instance settings: copied from the config file on this first boot",
      { keys: copied },
    );
  }
}
