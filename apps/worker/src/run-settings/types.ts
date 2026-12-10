import type { RevisionNarrativeConfig } from "brief-core";
import type {
  ConfigError,
  Effort,
  FullRegeneration,
  Generator,
  GeneratorConfig,
} from "generators";
import type { Logger } from "logging";
import type { InstanceSettingsReader } from "persistence";
import type { Result } from "types/utils";

/** The generator values of one reading, before the generator is built. */
export interface RunValues {
  /** The block the reading's generator is built from. */
  readonly generator: GeneratorConfig;
  /** Absent stays absent: the engine applies its own default. */
  readonly effort?: Effort;
  readonly fullRegeneration: FullRegeneration;
  readonly revisionNarrative: RevisionNarrativeConfig;
  readonly hugeSpanRatio: number;
  readonly detailConcurrency: number;
  readonly forceMultiCall: boolean;
}

/** What one run generates on, from its claim to its end. */
export interface RunSettings extends Omit<RunValues, "generator"> {
  /** The Instance settings revision the reading was taken at. */
  readonly revision: bigint;
  /** Built from the reading's block, its output already guarded for secrets. */
  readonly generator: Generator;
}

export interface RunSettingsSource {
  /** A new reading; a run takes one at its claim and keeps it. */
  read(): Promise<RunSettings>;
  /** The process's last reading. Throws before the first one. */
  current(): RunSettings;
}

/** Builds the guarded generator for one block; a refusal names its issues. */
export type GeneratorBuilder = (
  config: GeneratorConfig,
) => Promise<Result<Generator, ConfigError>>;

export interface RunSettingsSourceOptions {
  readonly reader: InstanceSettingsReader;
  /**
   * The config file's generator block, read for the keys no Instance setting
   * holds, such as `command` and `apiKeyEnv`.
   */
  readonly fileGenerator: GeneratorConfig;
  readonly buildGenerator: GeneratorBuilder;
  readonly log: Pick<Logger, "error">;
}

/** One reading's values as composed from its settings. */
export interface ComposedRunValues {
  /** Refused when the stored provider's own schema refuses the block. */
  readonly values: Result<RunValues, ConfigError>;
  /** Stored generator keys that did not parse and read as not set. */
  readonly unreadableKeys: readonly string[];
}
