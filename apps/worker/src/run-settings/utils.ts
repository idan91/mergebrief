import {
  FullRegenerations,
  type Generator,
  type GeneratorConfig,
} from "generators";
import type { Mutable } from "types/utils";
import type { RunSettings, RunSettingsFile, RunValues } from "./types";

/**
 * The one place a reading's generator values are decided. Every value is the
 * config file's; the Instance settings name none of them.
 */
export function composeRunValues(file: RunSettingsFile): RunValues {
  const values: Mutable<RunValues> = {
    generator: file.generator,
    fullRegeneration:
      file.generator.fullRegeneration ?? FullRegenerations.NEVER,
    revisionNarrative: file.revisionNarrative,
    hugeSpanRatio: file.hugeSpanRatio,
    detailConcurrency: file.detailConcurrency,
    forceMultiCall: file.forceMultiCall,
  };

  if (file.generator.effort !== undefined) {
    values.effort = file.generator.effort;
  }

  return values;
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

export function shapeRunSettings(
  values: RunValues,
  revision: bigint,
  generator: Generator,
): RunSettings {
  const settings: Mutable<RunSettings> = {
    revision,
    generator,
    fullRegeneration: values.fullRegeneration,
    revisionNarrative: values.revisionNarrative,
    hugeSpanRatio: values.hugeSpanRatio,
    detailConcurrency: values.detailConcurrency,
    forceMultiCall: values.forceMultiCall,
  };

  if (values.effort !== undefined) {
    settings.effort = values.effort;
  }

  return settings;
}
