import { ConnectionStates, type ConnectionState } from "types/connections";

/** The states of the secret in use. */
export const LIVE_STATES: readonly ConnectionState[] = [
  ConnectionStates.ACTIVE,
  ConnectionStates.FAILING,
];

/** The key ref Connections are sealed under when `SETTINGS_KEY_REF` names no other. */
export const DEFAULT_SETTINGS_KEY_REF = "SETTINGS_KEY_V1";

/** The most of a provider's refusal a row keeps. */
export const CONNECTION_CHECK_ERROR_MAX_LENGTH = 500;

/** The least time between two checks an Operator asks for of one type's key in use. */
export const CONNECTION_RECHECK_MIN_INTERVAL_MS = 60 * 1000;

/**
 * A check's calls each stop within seconds, so a lock held this long is a
 * worker that died holding it. graphile frees such a lock only after four
 * hours.
 */
export const CONNECTION_CHECK_STALE_LOCK_MS = 10 * 60 * 1000;

export const MS_PER_SECOND = 1000;

/**
 * The Instance settings list of the Connection types whose env variable the
 * first boot has read: an entry's key is the type. A type is read once, so a
 * Connection an Operator removed is never sealed back from the environment.
 */
export const ENV_KEYS_READ_SETTING_KEY = "connection-env-keys-read";
