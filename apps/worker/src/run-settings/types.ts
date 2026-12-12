import type { RevisionNarrativeConfig } from "brief-core";
import type {
  ConfigError,
  Effort,
  FullRegeneration,
  Generator,
  GeneratorConfig,
} from "generators";
import type { InstanceSettingsReader } from "persistence";
import type { Result } from "types/utils";
import type { WorkerConfig } from "../config";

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

/** The config file's generator values, as boot loaded them. */
export type RunSettingsFile = Pick<
  WorkerConfig,
  | "generator"
  | "detailConcurrency"
  | "forceMultiCall"
  | "revisionNarrative"
  | "hugeSpanRatio"
>;

/** Builds the guarded generator for one block; a refusal names its issues. */
export type GeneratorBuilder = (
  config: GeneratorConfig,
) => Promise<Result<Generator, ConfigError>>;

/** A block's generator, built before the source existed. */
export interface PrebuiltGenerator {
  readonly config: GeneratorConfig;
  readonly generator: Generator;
}

export interface RunSettingsSourceOptions {
  readonly reader: InstanceSettingsReader;
  readonly file: RunSettingsFile;
  readonly buildGenerator: GeneratorBuilder;
  /** Boot's build of the file's block; a reading of the same block reuses it. */
  readonly prebuilt?: PrebuiltGenerator;
}
