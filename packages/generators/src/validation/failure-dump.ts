import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { redactSecrets } from "../harness/redact";

/** What every failure dump's filename ends in; the worker's sweep finds its files by it. */
export const FAILURE_DUMP_SUFFIX = ".failed.json";

/** Disambiguates dump filenames within one process (Date.now can collide). */
let dumpCounter = 0;

/** A dump holds model output a PR may have steered: owner-readable only. */
const DUMP_FILE_MODE = 0o600;
const DUMP_DIR_MODE = 0o700;

export interface FailureDump {
  /** The start of the filename; every run of other characters than a letter, digit or `_` becomes `-`. */
  readonly label: string;
  readonly raw: string;
  readonly error: string;
}

/**
 * Persist a failed attempt's raw output so a schema failure is debuggable
 * after the fact (the Zod error alone doesn't show what the model actually
 * emitted), credential-shaped strings redacted. `redact` is the caller's own
 * masking and runs first. Best-effort, never throws.
 */
export function dumpFailure(
  failureDir: string,
  dump: FailureDump,
  redact: (text: string) => string = (text) => text,
): string | null {
  try {
    mkdirSync(failureDir, { recursive: true, mode: DUMP_DIR_MODE });
    const name = dump.label.replace(/\W+/g, "-");
    const file = join(
      failureDir,
      `${name}-${Date.now()}-${dumpCounter++}${FAILURE_DUMP_SUFFIX}`,
    );
    // Redact each field before serializing: JSON escaping would hide a
    // keyed secret's quotes from the redaction patterns.
    const body = JSON.stringify(
      {
        error: redactSecrets(redact(dump.error)),
        raw: redactSecrets(redact(dump.raw)),
      },
      null,
      2,
    );
    writeFileSync(file, body, { mode: DUMP_FILE_MODE });
    return file;
  } catch {
    return null;
  }
}
