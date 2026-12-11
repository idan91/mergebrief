import type { ValueOf } from "./utils";

/**
 * What a save does to the Instance's guard. Every save states it: a loosening
 * save lets more people in or raises a limit and needs the host passphrase
 * where one is set; a tightening save never asks for it, so it still works
 * while passphrase saves are locked. A save that is neither, such as the
 * draft wait or a value saved unchanged, asks for no passphrase either.
 */
export const SaveEffects = {
  LOOSENING: "loosening",
  TIGHTENING: "tightening",
  NEITHER: "neither",
} as const;
export type SaveEffect = ValueOf<typeof SaveEffects>;

export const DailyCaps = {
  /** The word that lifts the daily cap, as the config file, the database and the wire all write it. */
  UNLIMITED: "unlimited",
  /** The cap when nothing sets one, and the cap a stored value that does not parse falls back to. */
  DEFAULT: 300,
} as const;

/** The most run units the Instance starts on one UTC day, or no limit. */
export type DailyCap = number | typeof DailyCaps.UNLIMITED;

/** The shortest window each nightly purge keeps rows for, in days; a save and the purge's reading both hold it. */
export const RetentionFloorDays = {
  AUDIT: 30,
  PULL_REQUEST: 1,
} as const;

/** The longest window each nightly purge keeps rows for, in days: 100 years, whose cutoff is still a valid date. */
export const RetentionCeilingDays = {
  AUDIT: 36_500,
  PULL_REQUEST: 36_500,
} as const;
