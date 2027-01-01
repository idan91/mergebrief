import {
  DEFAULT_DETAIL_CONCURRENCY,
  DEFAULT_HUGE_SPAN_RATIO,
  DEFAULT_REVISION_NARRATIVE_ENABLED,
} from "brief-core";
import type { Generator, GeneratorConfig } from "generators";
import {
  composeGeneratorConfig,
  isProviderConnectionType,
  readGeneratorSettings,
  refuseUnreadableGeneratorRow,
  type GeneratorSettings,
} from "generators/generator-settings";
import { readStoredLinkFetch } from "generators/link-fetch";
import { readStoredTrackers } from "generators/stored-trackers";
import { readStoredJiraLinkHosts } from "generators/tracker-connections";
import type { TrackerConfig } from "generators/trackers";
import { LIVE_STATES, type InstanceSettingsReading } from "persistence";
import { InstanceConfigKeys } from "types/instance-config";
import type { ConnectionType } from "types/connections";
import type { Mutable } from "types/utils";
import {
  UnopenableReasons,
  type ConnectionsReading,
  type OpenedConnection,
  type UnopenableConnection,
} from "../connections";
import { readSecretPart } from "../connections/secret";
import {
  buildOutputSecrets,
  type OutputSecret,
} from "../task/generate/logic/output-secret";
import type {
  ComposedRunValues,
  RunSettings,
  RunValues,
  TrackerAccess,
} from "./types";
import type { RunModel } from "types/generations";
import { FullRegenerations } from "types/generator-config";

/** The built-in default of every value the settings leave unset. */
function resolveRunValues(
  generator: GeneratorConfig,
  stored: GeneratorSettings,
  ratioReadable: boolean,
  reads: Pick<RunValues, "linkFetch" | "jiraLinkHosts" | "trackers">,
): RunValues {
  const values: Mutable<RunValues> = {
    generator,
    ...reads,
    fullRegeneration: stored.fullRegeneration ?? FullRegenerations.NEVER,
    revisionNarrative: {
      enabled: stored.revisionNarrative ?? DEFAULT_REVISION_NARRATIVE_ENABLED,
    },
    hugeSpanRatio: stored.hugeSpanRatio ?? DEFAULT_HUGE_SPAN_RATIO,
    detailConcurrency: stored.detailConcurrency ?? DEFAULT_DETAIL_CONCURRENCY,
    forceMultiCall: stored.forceMultiCall ?? false,
  };

  if (ratioReadable) {
    values.defaultRatio = stored.hugeSpanRatio === undefined;
  }
  if (stored.effort !== undefined) {
    values.effort = stored.effort;
  }

  return values;
}

/**
 * The one place a reading's run values are decided: each from the reading's
 * settings, and the block's file-only keys from `fileGenerator`. A `pin`
 * replaces the stored provider and model in the block, nothing else.
 */
export function composeRunValues(
  fileGenerator: GeneratorConfig,
  reading: Pick<InstanceSettingsReading, "settings" | "entries">,
  pin?: RunModel,
): ComposedRunValues {
  const stored = readGeneratorSettings(reading.settings);
  const linkFetch = readStoredLinkFetch(reading);
  const linkHosts = readStoredJiraLinkHosts(reading.settings);
  const trackers = readStoredTrackers(reading.entries);
  const unreadable = {
    unreadableKeys: stored.unreadableKeys,
    unreadableLinkFetchKeys: linkFetch.unreadableKeys,
    unreadableTrackerKeys: linkHosts.unreadable
      ? [InstanceConfigKeys.JIRA_LINK_HOSTS]
      : [],
    unreadableTrackerEntryIds: trackers.unreadableEntryIds,
  };
  const refusal = refuseUnreadableGeneratorRow(stored);
  if (!refusal.ok) {
    return { values: refusal, ...unreadable };
  }
  const block = composeGeneratorConfig(fileGenerator, stored.values, pin);
  if (!block.ok) {
    return { values: block, ...unreadable };
  }

  const value = resolveRunValues(
    block.value,
    stored.values,
    !stored.unreadableKeys.includes(InstanceConfigKeys.HUGE_SPAN_RATIO),
    {
      linkFetch: linkFetch.policy,
      jiraLinkHosts: linkHosts.hosts,
      trackers: readTrackerConfigs(trackers.entries),
    },
  );
  return { values: { ok: true, value }, ...unreadable };
}

function readTrackerConfigs(
  entries: readonly { readonly tracker: TrackerConfig }[],
): readonly TrackerConfig[] {
  return entries.map((entry) => entry.tracker);
}

function sortObjectKeys(_key: string, value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return value;
  }

  const entries = Object.entries(value);
  entries.sort(([left], [right]) => (left < right ? -1 : 1));
  return Object.fromEntries(entries);
}

/** One text per block whatever order its keys were written in. */
export function serializeGeneratorConfig(config: GeneratorConfig): string {
  return JSON.stringify(config, sortObjectKeys);
}

/** The provider and model a block names; no model is the adapter's default. */
export function readRunModel(config: GeneratorConfig): RunModel {
  if (config.model === undefined) {
    return { provider: config.provider };
  }
  return { provider: config.provider, model: config.model };
}

/** Whether two runs generate on one provider and model; no model matches no model only. */
export function isSameRunModel(left: RunModel, right: RunModel): boolean {
  return left.provider === right.provider && left.model === right.model;
}

export function shapeRunSettings(
  values: RunValues,
  revision: bigint,
  generator: Generator,
  trackerAccess: TrackerAccess,
): RunSettings {
  const settings: Mutable<RunSettings> = {
    revision,
    generator,
    trackerAccess,
    runModel: readRunModel(values.generator),
    fullRegeneration: values.fullRegeneration,
    revisionNarrative: values.revisionNarrative,
    hugeSpanRatio: values.hugeSpanRatio,
    detailConcurrency: values.detailConcurrency,
    forceMultiCall: values.forceMultiCall,
    linkFetch: values.linkFetch,
    trackers: values.trackers,
  };

  if (values.defaultRatio !== undefined) {
    settings.defaultRatio = values.defaultRatio;
  }
  if (values.effort !== undefined) {
    settings.effort = values.effort;
  }

  return settings;
}

/** How a message, a mask and a guard hit name a Connection: by type, never by anything of its secret. */
export function nameConnection(type: ConnectionType): string {
  return `the ${type} Connection`;
}

/** What a message calls a Connection's secret: a provider's key, a tracker's token. */
export function nameSecret(type: ConnectionType): string {
  return isProviderConnectionType(type) ? "key" : "token";
}

/** The row whose key a provider's calls are sent with, if it opened. */
export function findLiveConnection<
  Row extends Pick<OpenedConnection, "type" | "state">,
>(type: ConnectionType, rows: readonly Row[]): Row | undefined {
  return rows.find(
    (row) => row.type === type && LIVE_STATES.includes(row.state),
  );
}

/** Why a provider has no key to run on, and what an Operator does about it. */
export function describeMissingConnection(
  type: ConnectionType,
  unopenable: readonly UnopenableConnection[],
): string {
  const name = nameConnection(type);
  const live = findLiveConnection(type, unopenable);
  if (live === undefined) {
    return `${name} holds no key in use: an Operator saves the provider's key as that Connection`;
  }
  if (live.reason === UnopenableReasons.HOST_CHANGED) {
    return `${name} was saved for another host than the one the instance sends to now, so its key does not open: an Operator saves the key again`;
  }
  return `${name} does not open under the instance's settings key: set the key it was sealed under again, or an Operator saves the provider's key again`;
}

/**
 * What one reading's guard scans for: the env's secrets and every Connection
 * secret that opened, whatever its state. A replaced or removed key is still
 * a secret, and a pending one already is.
 */
export function collectGuardSecrets(
  envSecrets: readonly OutputSecret[],
  connections: ConnectionsReading,
): OutputSecret[] {
  const connectionSecrets = connections.opened.flatMap((connection) =>
    buildOutputSecrets(
      nameConnection(connection.type),
      readSecretPart(connection.type, connection.secret),
    ),
  );
  return [...envSecrets, ...connectionSecrets];
}
