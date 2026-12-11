import type { ContextSourcesConfig, GeneratorConfig } from "generators";
import type { Logger } from "logging";
import type {
  ConnectionId,
  ConnectionRecheck,
  ConnectionStore,
  InstanceSettingsStore,
  KeyProvider,
} from "persistence";
import type { ConnectionState, ConnectionType } from "types/connections";
import type { ValueOf } from "types/utils";

/** A Connection's secret, opened for one reading. */
export interface OpenedConnection {
  readonly id: ConnectionId;
  readonly type: ConnectionType;
  readonly state: ConnectionState;
  /** The origin it opened under and is sent to. */
  readonly host: string;
  readonly secret: string;
}

export const UnopenableReasons = {
  /** Saved for another host than the one in effect now: the key must be pasted again. */
  HOST_CHANGED: "host-changed",
  /** The settings key is missing or another, or the sealed text is damaged. */
  SEAL: "seal",
} as const;
export type UnopenableReason = ValueOf<typeof UnopenableReasons>;

/** A row whose secret did not open, named without anything of it. */
export interface UnopenableConnection {
  readonly id: ConnectionId;
  readonly type: ConnectionType;
  readonly state: ConnectionState;
  readonly reason: UnopenableReason;
}

/** Every row that holds a secret, as one reading found it. */
export interface ConnectionsReading {
  readonly opened: readonly OpenedConnection[];
  readonly unopenable: readonly UnopenableConnection[];
}

export interface ConnectionSource {
  /** Opens every sealed row. A run reads once at its claim. */
  read(): Promise<ConnectionsReading>;
  /** Marks a live row `failing` with a refusal the caller already redacted. */
  markFailing(id: ConnectionId, error: string): Promise<boolean>;
}

export interface ConnectionSourceOptions {
  readonly store: Pick<
    ConnectionStore,
    "list" | "listSealed" | "markFailing" | "markUnopenable"
  >;
  /** Asks for a type's check again; absent means no reading asks. */
  readonly requestCheck?: ConnectionRecheck;
  readonly keyProvider: KeyProvider;
  /** The config file's generator block, which decides each provider's host. */
  readonly fileGenerator: GeneratorConfig;
  readonly log: Pick<Logger, "warn">;
}

export interface ConnectionBootOptions {
  readonly connections: Pick<
    ConnectionStore,
    | "findFallbackToken"
    | "listSealed"
    | "markUnopenable"
    | "requestRecheck"
    | "reseal"
    | "saveFirstActive"
  >;
  readonly settings: Pick<InstanceSettingsStore, "read" | "save">;
  /** The process env: the provider key variables are read from it once. */
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly keyProvider: KeyProvider;
  /** Names the key every Connection is sealed under. */
  readonly keyRef: string;
  readonly fileGenerator: GeneratorConfig;
  /** The config file's tracker entries: the variables each one's credential was read from. */
  readonly contextSources: ContextSourcesConfig;
  /** Every dotted path the config file sets: the lines boot names as no longer read. */
  readonly fileKeys: ReadonlySet<string>;
  readonly log: Pick<Logger, "info" | "warn">;
}

/** Why boot stops: a deterministic config error, one sentence per issue. */
export interface ConnectionBootRefusal {
  readonly issues: readonly string[];
}
