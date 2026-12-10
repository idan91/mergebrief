// The worker's first-boot copy of the config file into Instance settings,
// run once the schema is current and before the first settings reading.
import {
  listGeneratorSeeds,
  listUnreadableGeneratorKeys,
} from "generators/generator-settings";
import type { Logger } from "logging";
import { seedSettingValues, type AppDatabase } from "persistence";
import type { WorkerConfig } from "./config";

/** The file's values the copy reads. */
export type FirstBootFile = Pick<
  WorkerConfig,
  "fileSettingValues" | "generator"
>;

/**
 * Copies each moved value with no row yet: the daily cap, the draft wait and
 * the generator's keys, in one write. A key that has a row is left as it is,
 * so the file is read for a key exactly once.
 */
export async function seedInstanceSettings(
  handle: AppDatabase,
  file: FirstBootFile,
  log: Logger,
): Promise<void> {
  await seedSettingValues(handle, file.fileSettingValues, log, {
    seeds: listGeneratorSeeds(file.generator),
    listUnreadableKeys: listUnreadableGeneratorKeys,
  });
}
