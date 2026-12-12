import type { SpendView } from "contract";
import {
  ConfigValueTypes,
  InstanceConfigKeys,
  type InstanceConfigKey,
} from "types";

import { UnknownValues } from "@web/utils/open-enum/types";
import type { InstanceConfigEntry, InstanceConfigReadout } from "../../types";

import {
  FULL_PERCENT,
  MINUTES_PER_HOUR,
  MS_PER_MINUTE,
  NEAR_CAP_SHARE,
} from "./consts";
import {
  SpendLevels,
  type CountSentenceKey,
  type PresentKey,
  type SpendLevel,
  type SpendReading,
} from "./types";

function deriveSpendLevel(view: SpendView): SpendLevel {
  if (view.cap === undefined) {
    return SpendLevels.UNCAPPED;
  }
  if (view.startedRuns >= view.cap) {
    return SpendLevels.CAPPED;
  }
  const share = view.startedRuns / view.cap;
  if (share >= NEAR_CAP_SHARE) {
    return SpendLevels.NEAR;
  }
  return SpendLevels.CLEAR;
}

function formatResetRelative(resetsAt: Date, now: Date, locale: string) {
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const msLeft = resetsAt.getTime() - now.getTime();
  const minutesLeft = Math.max(1, Math.round(msLeft / MS_PER_MINUTE));
  if (minutesLeft < MINUTES_PER_HOUR) {
    const inMinutes = relative.format(minutesLeft, "minute");
    return inMinutes;
  }
  const hoursLeft = Math.round(minutesLeft / MINUTES_PER_HOUR);
  const inHours = relative.format(hoursLeft, "hour");
  return inHours;
}

/** The spend as the panel says it, read at `now`; `timeZone` absent is the viewer's own. */
export function deriveSpendReading(
  view: SpendView,
  now: Date,
  locale: string,
  timeZone?: string,
): SpendReading {
  const resetsAt = new Date(view.resetsAt);
  const clock: Intl.DateTimeFormatOptions = {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  };
  const localClock = new Intl.DateTimeFormat(locale, { ...clock, timeZone });
  const utcClock = new Intl.DateTimeFormat(locale, {
    ...clock,
    timeZone: "UTC",
  });
  const resetLocal = localClock.format(resetsAt);
  const resetUtc = utcClock.format(resetsAt);
  const readAtLocal = localClock.format(now);
  const level = deriveSpendLevel(view);
  const resetRelative = formatResetRelative(resetsAt, now, locale);
  const localIsUtc = resetLocal === resetUtc;

  return {
    level,
    resetLocal,
    resetUtc,
    resetRelative,
    localIsUtc,
    readAtLocal,
  };
}

/** Under the cap, at it, or past it: a cap lowered mid-day leaves the count above it. */
export function resolveCountKey(
  startedRuns: number,
  cap: number,
): CountSentenceKey {
  if (startedRuns > cap) {
    return "spend.overCap";
  }
  if (startedRuns === cap) {
    return "spend.allUsed";
  }
  return "spend.startedOfCap";
}

/** How much of the cap today's runs fill, in percent; a cap lowered mid-day leaves it full. */
export function deriveMeterFillPercent(
  startedRuns: number,
  cap: number,
): number {
  if (cap <= 0) {
    return FULL_PERCENT;
  }
  const counted = Math.min(startedRuns, cap);
  const percent = (counted / cap) * FULL_PERCENT;
  return percent;
}

/** The rows by key; a key this bundle predates has no row to sit in, so it is left out. */
export function indexConfigEntries(
  readout: InstanceConfigReadout,
): ReadonlyMap<InstanceConfigKey, InstanceConfigEntry> {
  const entries = new Map<InstanceConfigKey, InstanceConfigEntry>();
  for (const entry of readout.keys) {
    if (entry.key !== UnknownValues.UNKNOWN) {
      entries.set(entry.key, entry);
    }
  }
  return entries;
}

/** The keys the config read sent, in the order asked, each with what the read holds for it. */
export function listPresentKeys(
  keys: readonly InstanceConfigKey[],
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>,
): readonly PresentKey[] {
  return keys.flatMap((configKey) => {
    const entry = entries.get(configKey);
    return entry === undefined ? [] : [{ configKey, entry }];
  });
}

/** The config file lines the entries name as left over, each once, in entry order; several keys can name one line. */
export function listDistinctLeftovers(
  entries: readonly (Pick<InstanceConfigEntry, "leftover"> | undefined)[],
): readonly string[] {
  const lines = entries.flatMap((entry) => entry?.leftover ?? []);
  return [...new Set(lines)];
}

/** The config file's dotted keys still set for keys that moved to the database, a key this bundle predates included. */
export function listLeftovers(
  readout: InstanceConfigReadout,
): readonly string[] {
  return listDistinctLeftovers(readout.keys);
}

/** The config file lines a group's keys left behind, for an editor drawn in place of the group's rows. */
export function listGroupLeftovers(
  keys: readonly InstanceConfigKey[],
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>,
): readonly string[] {
  return listDistinctLeftovers(keys.map((key) => entries.get(key)));
}

/** Whether the read says the host passphrase is set; no read, no key or a value it cannot read counts as off. */
export function isPassphraseOn(
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry> | undefined,
): boolean {
  const value = entries?.get(InstanceConfigKeys.SETTINGS_PASSPHRASE)?.value;
  return value?.type === ConfigValueTypes.SCALAR && value.scalar === true;
}
