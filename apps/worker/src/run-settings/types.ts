import type {
  RevisionNarrativeConfig,
  SharedRootDeps,
  TrackerCredentials,
} from "brief-core";
import type {
  ConfigError,
  Generator,
  GeneratorConfig,
  HandedApiKey,
} from "generators";
import type { TrackerConfig } from "generators/trackers";
import type { Logger } from "logging";
import type { ConnectionId, InstanceSettingsReader } from "persistence";
import type { ConnectionType } from "types/connections";
import type { Result } from "types/utils";
import type { ConnectionSource, ConnectionsReading } from "../connections";
import type { RateLimitGates } from "../rate-limit-gate";
import type { OutputSecret } from "../task/generate/logic/output-secret";
import type { RunModel } from "types/generations";
import type { Effort, FullRegeneration } from "types/generator-config";
import type { LinkFetchPolicy } from "types/link-fetch";

/** The generator values of one reading, before the generator is built. */
export interface RunValues {
  /** The block the reading's generator is built from. */
  readonly generator: GeneratorConfig;
  /** Absent stays absent: the engine applies its own default. */
  readonly effort?: Effort;
  readonly fullRegeneration: FullRegeneration;
  readonly revisionNarrative: RevisionNarrativeConfig;
  readonly hugeSpanRatio: number;
  readonly defaultRatio?: boolean;
  readonly detailConcurrency: number;
  readonly forceMultiCall: boolean;
  /** The links the run's context providers may fetch: off when a stored value does not parse. */
  readonly linkFetch: LinkFetchPolicy;
  /** The Jira site's link hosts: none when the stored value does not parse. */
  readonly jiraLinkHosts: readonly string[];
  /** The instance's boards, a repo whose settings name none reads these: each stored entry that parses. */
  readonly trackers: readonly TrackerConfig[];
}

/** What a run's ticket reads use: the trackers whose Connection is live, each with its credential. */
export interface TrackerAccess {
  readonly contextSources: SharedRootDeps["contextSources"];
  readonly credentials: TrackerCredentials;
}

/** What one run generates on, from its claim to its end. */
export interface RunSettings extends Omit<
  RunValues,
  "generator" | "jiraLinkHosts"
> {
  /** The Instance settings revision the reading was taken at. */
  readonly revision: bigint;
  /** Built from the reading's block, its output already guarded for secrets. */
  readonly generator: Generator;
  /** The provider and model the block names: what the run's attempt row and stored parts record. */
  readonly runModel: RunModel;
  /** Read from the same Connections reading the generator was built on. */
  readonly trackerAccess: TrackerAccess;
}

export interface RunSettingsSource {
  /**
   * A new reading; a run takes one at its claim and keeps it. With `pin`, the
   * generator is built for that provider and model in place of the stored
   * ones, and every other value is still the new reading's.
   */
  read(pin?: RunModel): Promise<RunSettings>;
  /** The process's last unpinned reading; none before the first one that built a generator. */
  current(): RunSettings | undefined;
}

/**
 * Builds the adapter for one block, its output not yet guarded; a refusal
 * names its issues. `apiKey` is the provider's Connection key, absent for a
 * harness provider.
 */
export type GeneratorBuilder = (
  config: GeneratorConfig,
  apiKey?: HandedApiKey,
) => Promise<Result<Generator, ConfigError>>;

export interface RunSettingsSourceOptions {
  readonly reader: InstanceSettingsReader;
  /**
   * The config file's generator block, read for the keys no Instance setting
   * holds, such as `command` and `baseUrl`.
   */
  readonly fileGenerator: GeneratorConfig;
  readonly buildGenerator: GeneratorBuilder;
  /** Read once per reading: the provider's key, and every secret the guard scans for. */
  readonly connections: ConnectionSource;
  /** The secrets the env holds, in every form the output secret guard scans for. */
  readonly envSecrets: readonly OutputSecret[];
  /** One limit per Connection, kept across the generators built on it. */
  readonly rateLimits: RateLimitGates;
  readonly log: Pick<Logger, "error" | "warn">;
}

/** One reading's values as composed from its settings. */
export interface ComposedRunValues {
  /** Refused when the stored provider's own schema refuses the block. */
  readonly values: Result<RunValues, ConfigError>;
  /** Stored generator keys that did not parse and read as not set. */
  readonly unreadableKeys: readonly string[];
  /** Stored link fetching keys that did not parse, so the reading fetches no link. */
  readonly unreadableLinkFetchKeys: readonly string[];
  /** Stored tracker keys that did not parse and read as none. */
  readonly unreadableTrackerKeys: readonly string[];
  /** Stored tracker entries skipped: they do not parse or break a rule across entries. */
  readonly unreadableTrackerEntryIds: readonly bigint[];
}

/** The generator a reading's calls run on now, and the Connection whose key it holds. */
export interface ActiveGenerator {
  /** Its output already guarded. */
  readonly generator: Generator;
  readonly connectionId: ConnectionId;
  /** What the guard scans for, to mask a stored refusal with. */
  readonly secrets: readonly OutputSecret[];
}

export interface FollowConnectionDeps {
  readonly type: ConnectionType;
  readonly connections: ConnectionSource;
  /** Builds the guarded generator on the live Connection of a fresh reading. */
  readonly buildOn: (
    connections: ConnectionsReading,
  ) => Promise<ActiveGenerator>;
  readonly log: Pick<Logger, "warn">;
}
