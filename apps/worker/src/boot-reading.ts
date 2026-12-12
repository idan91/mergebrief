// The settings reading a worker takes once at boot, before any job is claimed.
import { ConfigErrorReasons } from "generators";
import type { Logger } from "logging";
import {
  ConnectionKeyRefusedError,
  ConnectionUnavailableError,
  isUnreadableGeneratorRowError,
  RunSettingsError,
  type RunSettingsSource,
} from "./run-settings";

/**
 * Builds the stored block's generator once, so what cannot run is in the log
 * before the first job. Only a refusal a retry may clear stops the boot: its
 * throw exits 1 and the restart reads again. Every other refusal leaves the
 * worker running, since sync-entry, the Connection checks and the sweeps need
 * no provider, and Settings takes another provider only once a worker checked
 * its key. So does a CLI probe with no verdict, which a CLI that hangs on
 * every run would restart for good. Each job then ends failed, or retries
 * that probe. A stored generator row that does not parse was logged already.
 */
export async function takeBootReading(
  source: RunSettingsSource,
  log: Pick<Logger, "error" | "warn">,
): Promise<void> {
  try {
    await source.read();
  } catch (error) {
    const startsWithoutKey =
      error instanceof ConnectionUnavailableError ||
      error instanceof ConnectionKeyRefusedError;
    if (startsWithoutKey) {
      log.warn(
        `worker composition: ${error.message}; every generation fails until then`,
        { connectionType: error.connectionType },
      );
      return;
    }
    if (isUnreadableGeneratorRowError(error)) {
      return;
    }
    if (!(error instanceof RunSettingsError)) {
      throw error;
    }
    const message = `worker composition: invalid generator configuration — ${error.issues.join("; ")}`;
    if (error.reason === ConfigErrorReasons.PROBE_NO_VERDICT) {
      log.error(
        `${message}; the worker starts, and each generation tries the CLI again`,
      );
      return;
    }
    if (error.transient) {
      throw new Error(message, { cause: error });
    }
    log.error(
      `${message}; the worker starts, and every generation fails until an Operator saves a provider and model that run here`,
    );
  }
}
