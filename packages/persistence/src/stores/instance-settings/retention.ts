// The two retention windows as Instance settings, read by the nightly purges
// and judged by the save route alike. A window is the one setting whose save
// destroys data, so a stored value this parse refuses never shortens one: it
// reads as forever and the purge deletes nothing under it.
import {
  InstanceConfigKeys,
  type InstanceConfigKey,
} from "types/instance-config";
import {
  RetentionCeilingDays,
  RetentionFloorDays,
} from "types/instance-settings";
import { z } from "zod/v4";

/** Days each purge keeps rows for; `null` keeps them forever. */
export interface StoredRetention {
  readonly pullRequestDays: number | null;
  readonly auditDays: number | null;
}

export interface StoredRetentionReading {
  readonly retention: StoredRetention;
  /** Keys whose stored value did not parse and read as forever, for the reader to log; never a value. */
  readonly unreadableKeys: readonly InstanceConfigKey[];
}

function buildRetentionDaysSchema(
  floorDays: number,
  ceilingDays: number,
): z.ZodType<number | null> {
  return z.number().int().min(floorDays).max(ceilingDays).nullable();
}

/** A closed pull request's window: whole days from one to the ceiling, or `null` for forever. */
export const pullRequestRetentionSchema = buildRetentionDaysSchema(
  RetentionFloorDays.PULL_REQUEST,
  RetentionCeilingDays.PULL_REQUEST,
);

/** The audit history's window: whole days from 30 to the ceiling, or `null` for forever. */
export const auditRetentionSchema = buildRetentionDaysSchema(
  RetentionFloorDays.AUDIT,
  RetentionCeilingDays.AUDIT,
);

interface StoredWindow {
  readonly days: number | null;
  readonly readable: boolean;
}

function readWindow(
  settings: ReadonlyMap<string, unknown>,
  key: InstanceConfigKey,
  schema: z.ZodType<number | null>,
): StoredWindow {
  if (!settings.has(key)) {
    return { days: null, readable: true };
  }
  const parsed = schema.safeParse(settings.get(key));
  return parsed.success
    ? { days: parsed.data, readable: true }
    : { days: null, readable: false };
}

/**
 * Both windows from one settings reading. No row reads as forever, the file's
 * default; a stored value the save's rule refuses, an audit window under 30
 * days included, reads as forever too and names its key.
 */
export function readStoredRetention(
  settings: ReadonlyMap<string, unknown>,
): StoredRetentionReading {
  const pullRequest = readWindow(
    settings,
    InstanceConfigKeys.PULL_REQUEST_RETENTION,
    pullRequestRetentionSchema,
  );
  const audit = readWindow(
    settings,
    InstanceConfigKeys.AUDIT_RETENTION,
    auditRetentionSchema,
  );
  const unreadableKeys: InstanceConfigKey[] = [];
  if (!pullRequest.readable) {
    unreadableKeys.push(InstanceConfigKeys.PULL_REQUEST_RETENTION);
  }
  if (!audit.readable) {
    unreadableKeys.push(InstanceConfigKeys.AUDIT_RETENTION);
  }
  return {
    retention: { pullRequestDays: pullRequest.days, auditDays: audit.days },
    unreadableKeys,
  };
}

/** What the first boot copies: the file's windows, forever as `null`. */
export function listRetentionSeeds(
  file: StoredRetention,
): readonly (readonly [key: InstanceConfigKey, value: number | null])[] {
  return [
    [InstanceConfigKeys.PULL_REQUEST_RETENTION, file.pullRequestDays],
    [InstanceConfigKeys.AUDIT_RETENTION, file.auditDays],
  ];
}
