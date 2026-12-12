import {
  DEFAULT_DETAIL_CONCURRENCY,
  DEFAULT_HUGE_SPAN_RATIO,
  DEFAULT_REVISION_NARRATIVE_ENABLED,
} from "brief-core";
import {
  FullRegenerations,
  type Generator,
  type GeneratorConfig,
} from "generators";
import {
  composeGeneratorConfig,
  readGeneratorSettings,
  type GeneratorSettings,
} from "generators/generator-settings";
import type { Mutable } from "types/utils";
import type { ComposedRunValues, RunSettings, RunValues } from "./types";

/** The built-in default of every value the settings leave unset. */
function resolveRunValues(
  generator: GeneratorConfig,
  stored: GeneratorSettings,
): RunValues {
  const values: Mutable<RunValues> = {
    generator,
    fullRegeneration: stored.fullRegeneration ?? FullRegenerations.NEVER,
    revisionNarrative: {
      enabled: stored.revisionNarrative ?? DEFAULT_REVISION_NARRATIVE_ENABLED,
    },
    hugeSpanRatio: stored.hugeSpanRatio ?? DEFAULT_HUGE_SPAN_RATIO,
    detailConcurrency: stored.detailConcurrency ?? DEFAULT_DETAIL_CONCURRENCY,
    forceMultiCall: stored.forceMultiCall ?? false,
  };

  if (stored.effort !== undefined) {
    values.effort = stored.effort;
  }

  return values;
}

/**
 * The one place a reading's generator values are decided: each from the
 * reading's settings, and the block's file-only keys from `fileGenerator`.
 */
export function composeRunValues(
  fileGenerator: GeneratorConfig,
  settings: ReadonlyMap<string, unknown>,
): ComposedRunValues {
  const stored = readGeneratorSettings(settings);
  const block = composeGeneratorConfig(fileGenerator, stored.values);
  if (!block.ok) {
    return { values: block, unreadableKeys: stored.unreadableKeys };
  }

  return {
    values: { ok: true, value: resolveRunValues(block.value, stored.values) },
    unreadableKeys: stored.unreadableKeys,
  };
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
