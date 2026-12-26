// The settings a run generates on. A run takes one reading at its claim and
// keeps it to its end, so a change saved mid-run reaches the next claim only.
import {
  ConfigErrorReasons,
  type ConfigError,
  type ConfigErrorReason,
  type Generator,
  type GeneratorConfig,
} from "generators";
import {
  findConnectionType,
  GENERATOR_SETTING_KEY,
} from "generators/generator-settings";
import type { ConnectionId, InstanceSettingsReading } from "persistence";
import type { ConnectionType } from "types/connections";
import { Efforts } from "types/generator-config";
import { InstanceConfigKeys } from "types/instance-config";
import { GenerationFailureCodes, type RunModel } from "types/generations";
import type { Result } from "types/utils";
import type { ConnectionsReading, OpenedConnection } from "../connections";
import { gateGenerator } from "../rate-limit-gate";
import { PermanentJobError } from "../task/failure";
import { guardGeneratorOutput } from "../task/generate/logic/output-secret";
import { followConnection } from "./logic/follow-connection";
import { markConnectionFailing } from "./logic/mark-failing";
import { buildTrackerAccess } from "./logic/tracker-access";
import type {
  ActiveGenerator,
  ComposedRunValues,
  FollowConnectionDeps,
  RunSettings,
  RunSettingsSource,
  RunSettingsSourceOptions,
  RunValues,
} from "./types";
import {
  collectGuardSecrets,
  composeRunValues,
  describeMissingConnection,
  findLiveConnection,
  nameConnection,
  serializeGeneratorConfig,
  shapeRunSettings,
} from "./utils";

export type { RunSettings, RunSettingsSource } from "./types";

/**
 * A reading with no generator to run on: the stored provider's schema refused
 * its block, or the build failed. `transient` is a build a retry may clear,
 * such as a preflight that met a network fault. `reason` is the adapter's
 * own, where it gave one.
 */
export class RunSettingsError extends Error {
  readonly issues: readonly string[];
  readonly transient: boolean;
  readonly reason?: ConfigErrorReason;

  constructor(error: ConfigError) {
    super(`invalid generator configuration: ${error.issues.join("; ")}`);
    this.name = "RunSettingsError";
    this.issues = error.issues;
    this.transient = error.transient === true;
    if (error.reason !== undefined) {
      this.reason = error.reason;
    }
  }
}

/** Whether a reading was refused for a stored generator row that does not parse: boot goes on, each claim fails. */
export function isUnreadableGeneratorRowError(
  error: unknown,
): error is RunSettingsError {
  return (
    error instanceof RunSettingsError &&
    error.reason === ConfigErrorReasons.GENERATOR_ROW_UNREADABLE
  );
}

function isKeyRejected(error: unknown): error is RunSettingsError {
  return (
    error instanceof RunSettingsError &&
    error.reason === ConfigErrorReasons.KEY_REJECTED
  );
}

/**
 * A reading whose API provider has no Connection to take its key from: none
 * saved, or one that does not open. No retry clears it, so a job that meets
 * it ends failed for good, and the message says what an Operator does.
 */
export class ConnectionUnavailableError extends PermanentJobError {
  readonly connectionType: ConnectionType;

  constructor(connectionType: ConnectionType, message: string) {
    super(message, {
      failure: {
        code: GenerationFailureCodes.GENERATION_CONFIG,
        params: { detail: message },
      },
    });
    this.name = "ConnectionUnavailableError";
    this.connectionType = connectionType;
  }
}

/**
 * A reading whose provider refused the Connection's key while the generator
 * was built. The Connection is marked `failing` and no retry clears it, so a
 * job that meets it ends `provider-auth` until an Operator saves a new key.
 */
export class ConnectionKeyRefusedError extends PermanentJobError {
  readonly connectionType: ConnectionType;
  readonly connectionId: ConnectionId;

  constructor(connectionType: ConnectionType, connectionId: ConnectionId) {
    super(
      `the provider refused the key of ${nameConnection(connectionType)}: save a new key for it`,
      { failure: { code: GenerationFailureCodes.PROVIDER_AUTH } },
    );
    this.name = "ConnectionKeyRefusedError";
    this.connectionType = connectionType;
    this.connectionId = connectionId;
  }
}

/**
 * The builds worth keeping: the newest block's, and beside it the one a
 * retry pinned to its stored parts' model runs on. A run in flight holds its
 * own generator.
 */
const BUILT_GENERATORS_MAX = 2;

function requireBuilt(built: Result<Generator, ConfigError>): Generator {
  if (!built.ok) {
    throw new RunSettingsError(built.error);
  }
  return built.value;
}

interface ComposedReading {
  readonly revision: bigint;
  readonly composed: ComposedRunValues;
}

export function createRunSettingsSource(
  options: RunSettingsSourceOptions,
): RunSettingsSource {
  // Keyed by the block's canonical text and the row id of the Connection
  // whose key it was built on; the entry read longest ago goes first.
  const built = new Map<string, Promise<Generator>>();
  let composedLast: ComposedReading | undefined;
  let last: RunSettings | undefined;

  /**
   * Composes a revision's values once, so a stored value that does not parse
   * is logged once per reading and not once per run.
   */
  function composeOnce(reading: InstanceSettingsReading): RunValues {
    if (composedLast?.revision !== reading.revision) {
      const composed = composeRunValues(options.fileGenerator, reading);
      for (const key of composed.unreadableKeys) {
        options.log.error(
          key === GENERATOR_SETTING_KEY
            ? "run settings: the stored provider, model and effort do not parse, so every run is refused until the provider is chosen again"
            : "run settings: a stored generator value does not parse, so it reads as not set",
          { key },
        );
      }
      for (const key of composed.unreadableLinkFetchKeys) {
        options.log.error(
          "run settings: a stored link fetching value does not parse, so no link is fetched",
          { key },
        );
      }
      for (const key of composed.unreadableTrackerKeys) {
        options.log.error(
          "run settings: a stored tracker value does not parse, so it reads as none",
          { key },
        );
      }
      for (const entryId of composed.unreadableTrackerEntryIds) {
        options.log.error(
          "run settings: a stored tracker entry does not parse or clashes with another, so no run reads it",
          { key: InstanceConfigKeys.TRACKERS, entryId: String(entryId) },
        );
      }
      composedLast = { revision: reading.revision, composed };
    }

    const { values } = composedLast.composed;
    if (!values.ok) {
      throw new RunSettingsError(values.error);
    }
    return values.value;
  }

  function buildShared(
    config: GeneratorConfig,
    connection?: OpenedConnection,
  ): Promise<Generator> {
    const key = `${serializeGeneratorConfig(config)}\n${connection?.id ?? ""}`;
    const kept = built.get(key);
    if (kept !== undefined) {
      // Read again, so the build in use outlives one a single retry asked for.
      built.delete(key);
      built.set(key, kept);
      return kept;
    }

    const apiKey =
      connection === undefined
        ? undefined
        : {
            value: connection.secret,
            rejectedAdvice: `save a new key for ${nameConnection(connection.type)}`,
          };
    const generator = options
      .buildGenerator(config, apiKey)
      .then(requireBuilt)
      .then((api) =>
        // A CLI provider, which has no Connection, holds no stream here.
        connection === undefined
          ? api
          : gateGenerator(
              api,
              options.rateLimits.forCalls(
                connection.id,
                api.origin(Efforts.LOW).model,
              ),
            ),
      );
    keepBuild(key, generator);
    return generator;
  }

  function keepBuild(key: string, generator: Promise<Generator>): void {
    built.set(key, generator);
    const [oldest] = built.keys();
    if (built.size > BUILT_GENERATORS_MAX && oldest !== undefined) {
      built.delete(oldest);
    }
    // A failed build is not kept: the next reading builds again.
    generator.catch(() => {
      if (built.get(key) === generator) {
        built.delete(key);
      }
    });
  }

  function requireLiveConnection(
    type: ConnectionType,
    connections: ConnectionsReading,
  ): OpenedConnection {
    const live = findLiveConnection(type, connections.opened);
    if (live === undefined) {
      throw new ConnectionUnavailableError(
        type,
        describeMissingConnection(type, connections.unopenable),
      );
    }
    return live;
  }

  async function buildOnConnection(
    config: GeneratorConfig,
    type: ConnectionType,
    connections: ConnectionsReading,
  ): Promise<ActiveGenerator> {
    const live = requireLiveConnection(type, connections);
    const secrets = collectGuardSecrets(options.envSecrets, connections);
    const generator = await buildShared(config, live).catch(
      async (error: unknown) => {
        if (!isKeyRejected(error)) {
          throw error;
        }
        const refused = { connectionId: live.id, secrets };
        const deps = {
          type,
          connections: options.connections,
          log: options.log,
        };
        await markConnectionFailing(deps, refused, error.issues.join("; "));
        throw new ConnectionKeyRefusedError(type, live.id);
      },
    );
    return {
      generator: guardGeneratorOutput(generator, secrets),
      connectionId: live.id,
      secrets,
    };
  }

  async function buildForReading(
    config: GeneratorConfig,
    connections: ConnectionsReading,
  ): Promise<Generator> {
    const type = findConnectionType(config.provider);
    if (type === undefined) {
      const secrets = collectGuardSecrets(options.envSecrets, connections);
      return guardGeneratorOutput(await buildShared(config), secrets);
    }
    const deps: FollowConnectionDeps = {
      type,
      connections: options.connections,
      buildOn: (fresh) => buildOnConnection(config, type, fresh),
      log: options.log,
    };
    return followConnection(
      deps,
      await buildOnConnection(config, type, connections),
    );
  }

  /** A pinned reading's values: composed apart, so they never stand in for the revision's own. */
  function composePinned(
    reading: InstanceSettingsReading,
    pin: RunModel,
  ): RunValues {
    const { values } = composeRunValues(options.fileGenerator, reading, pin);
    if (!values.ok) {
      throw new RunSettingsError(values.error);
    }
    return values.value;
  }

  return {
    async read(pin) {
      const reading = await options.reader.read();
      const values =
        pin === undefined ? composeOnce(reading) : composePinned(reading, pin);
      const connections = await options.connections.read();
      const generator = await buildForReading(values.generator, connections);
      const trackerAccess = buildTrackerAccess(
        connections.opened,
        values.jiraLinkHosts,
      );

      const settings = shapeRunSettings(
        values,
        reading.revision,
        generator,
        trackerAccess,
      );
      const isNewest = last === undefined || settings.revision >= last.revision;
      if (pin === undefined && isNewest) {
        last = settings;
      }
      return settings;
    },
    current: () => last,
  };
}
