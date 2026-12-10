// The one settings reading a retention sweep takes when it starts and uses
// to its end, so a save landing mid-run changes nothing it already decided.
import type { Logger } from "logging";
import {
  readStoredRetention,
  type InstanceSettingsReader,
  type StoredRetention,
} from "persistence";
import { InstanceConfigKeys } from "types/instance-config";

/** Each sweep's window and the key it is stored under. */
const WINDOW_KEYS = {
  pullRequestDays: InstanceConfigKeys.PULL_REQUEST_RETENTION,
  auditDays: InstanceConfigKeys.AUDIT_RETENTION,
} as const satisfies Record<keyof StoredRetention, string>;

/**
 * One sweep's window from one reading. A stored window that does not parse
 * reads as forever, so the sweep deletes nothing under it, and its key is
 * logged, never its value. The other sweep logs its own key.
 */
export async function readRetentionWindow(
  settings: InstanceSettingsReader,
  log: Logger,
  window: keyof StoredRetention,
): Promise<number | null> {
  const reading = await settings.read();
  const { retention, unreadableKeys } = readStoredRetention(reading.settings);
  const key = WINDOW_KEYS[window];
  if (unreadableKeys.includes(key)) {
    log.error(
      "instance settings: a stored retention window does not parse, so it reads as forever and the purge deletes nothing under it",
      { key },
    );
  }
  return retention[window];
}
