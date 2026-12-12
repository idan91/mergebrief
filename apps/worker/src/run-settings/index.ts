// The settings a run generates on. A run takes one reading at its claim and
// keeps it to its end, so a change saved mid-run reaches the next claim only.
import type { ConfigError, Generator, GeneratorConfig } from "generators";
import type { Result } from "types/utils";
import type {
  PrebuiltGenerator,
  RunSettings,
  RunSettingsSource,
  RunSettingsSourceOptions,
} from "./types";
import {
  composeRunValues,
  serializeGeneratorConfig,
  shapeRunSettings,
} from "./utils";

export type { RunSettings, RunSettingsSource } from "./types";

/**
 * A reading whose generator could not be built. `transient` is a build a
 * retry may clear, such as a preflight that met a network fault.
 */
export class RunSettingsError extends Error {
  readonly issues: readonly string[];
  readonly transient: boolean;

  constructor(error: ConfigError) {
    super(`invalid generator configuration: ${error.issues.join("; ")}`);
    this.name = "RunSettingsError";
    this.issues = error.issues;
    this.transient = error.transient === true;
  }
}

interface BuiltGenerator {
  /** The block's canonical text. */
  readonly key: string;
  readonly generator: Promise<Generator>;
}

function requireBuilt(built: Result<Generator, ConfigError>): Generator {
  if (!built.ok) {
    throw new RunSettingsError(built.error);
  }
  return built.value;
}

function keepPrebuilt(
  prebuilt: PrebuiltGenerator | undefined,
): BuiltGenerator | undefined {
  if (prebuilt === undefined) {
    return undefined;
  }
  return {
    key: serializeGeneratorConfig(prebuilt.config),
    generator: Promise.resolve(prebuilt.generator),
  };
}

export function createRunSettingsSource(
  options: RunSettingsSourceOptions,
): RunSettingsSource {
  // One entry: a run in flight holds its own generator, so only the newest
  // block's build is worth keeping.
  let built = keepPrebuilt(options.prebuilt);
  let last: RunSettings | undefined;

  function buildShared(config: GeneratorConfig): Promise<Generator> {
    const key = serializeGeneratorConfig(config);
    if (built?.key === key) {
      return built.generator;
    }

    const generator = options.buildGenerator(config).then(requireBuilt);
    const entry: BuiltGenerator = { key, generator };
    built = entry;
    // A failed build is not kept: the next reading builds again.
    generator.catch(() => {
      if (built === entry) {
        built = undefined;
      }
    });
    return generator;
  }

  return {
    async read() {
      const reading = await options.reader.read();
      const values = composeRunValues(options.file);
      const generator = await buildShared(values.generator);

      const settings = shapeRunSettings(values, reading.revision, generator);
      if (last === undefined || settings.revision >= last.revision) {
        last = settings;
      }
      return settings;
    },
    current() {
      if (last === undefined) {
        throw new Error("run settings: current() ran before the first reading");
      }
      return last;
    },
  };
}
