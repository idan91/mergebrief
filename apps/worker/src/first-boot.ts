// The worker's first-boot copy of the config file into Instance settings,
// run once the schema is current and before the first settings reading.
import {
  listGeneratorSeeds,
  listUnreadableGeneratorKeys,
} from "generators/generator-settings";
import {
  listTriggerConditionSeeds,
  listUnreadableTriggerConditionKeys,
} from "generators/trigger-conditions";
import type { Logger } from "logging";
import { seedSettingValues, type AppDatabase } from "persistence";
import type { WorkerConfig } from "./config";

/** The file's values the copy reads; no `triggerConditions` is a file that sets none. */
export interface FirstBootFile extends Pick<
  WorkerConfig,
  "fileSettingValues" | "generator"
> {
  readonly triggerConditions?: WorkerConfig["triggerConditions"];
}

/**
 * Copies each moved value with no row yet: the daily cap, the draft wait,
 * the generator's keys and the trigger conditions, in one write. A key that
 * has a row is left as it is, so the file is read for a key exactly once.
 */
export async function seedInstanceSettings(
  handle: AppDatabase,
  file: FirstBootFile,
  log: Logger,
): Promise<void> {
  await seedSettingValues(handle, file.fileSettingValues, log, {
    seeds: [
      ...listGeneratorSeeds(file.generator),
      ...listTriggerConditionSeeds(file.triggerConditions),
    ],
    listUnreadableKeys: (settings) => [
      ...listUnreadableGeneratorKeys(settings),
      ...listUnreadableTriggerConditionKeys(settings),
    ],
  });
}
