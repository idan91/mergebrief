import type { ValueOf } from "./utils";

/**
 * What a Connection holds a secret for. A model provider's type is its
 * provider id, as the `generator` setting writes it.
 */
export const ConnectionTypes = {
  ANTHROPIC: "anthropic",
  OPENAI: "openai",
  OPENROUTER: "openrouter",
} as const;
export type ConnectionType = ValueOf<typeof ConnectionTypes>;

/** Where one saved secret stands. A type holds one pending, one live and one rejected row at most. */
export const ConnectionStates = {
  /** Saved and waiting for its check; nothing uses it yet. */
  PENDING: "pending",
  /** The secret in use: its last check passed. */
  ACTIVE: "active",
  /** The secret in use, which the provider has since refused. */
  FAILING: "failing",
  /** Replaced or removed; kept sealed so the output secret guard still knows it. */
  RETIRED: "retired",
  /** Its first check failed: the secret is deleted and the row keeps the provider's error. */
  REJECTED: "rejected",
} as const;
export type ConnectionState = ValueOf<typeof ConnectionStates>;

/**
 * How long a replaced or removed secret stays sealed, for the output secret
 * guard alone: a run claimed before the change may still echo it. The purge
 * runs hourly, so a row may outlive it by up to an hour.
 */
export const RETIRED_CONNECTION_RETENTION_MS = 24 * 60 * 60 * 1000;

/** Where a provider says a model stands. A retired model can no longer be called and is never stored. */
export const ModelLifecycles = {
  ACTIVE: "active",
  DEPRECATED: "deprecated",
  RETIRED: "retired",
} as const;
export type ModelLifecycle = ValueOf<typeof ModelLifecycles>;
