import {
  ConnectionTypes,
  ModelLifecycles,
  type ConnectionType,
} from "types/connections";
import { OPENROUTER_LEAD_COUNT } from "../consts";
import type { ProviderModel, StoredProviderModel } from "../types";

type MarkLead = (model: ProviderModel, place: number) => boolean;

/** The listed models with each id once, at its first place: the store keys a model by its id. */
function dropRepeatedIds(models: readonly ProviderModel[]): ProviderModel[] {
  const seen = new Set<string>();
  return models.filter((model) => {
    const isFirst = !seen.has(model.id);
    seen.add(model.id);
    return isFirst;
  });
}

function toStoredModels(
  models: readonly ProviderModel[],
  markLead: MarkLead,
): StoredProviderModel[] {
  return dropRepeatedIds(models).map((model, rank) => ({
    id: model.id,
    displayName: model.displayName,
    releasedAt: model.releasedAt,
    retiresAt: model.retiresAt,
    line: model.line,
    lifecycle: model.lifecycle,
    rank,
    isLead: markLead(model, rank),
  }));
}

function isStorableClaude(model: ProviderModel): boolean {
  const isRetired = model.lifecycle === ModelLifecycles.RETIRED;
  return model.supportsStructuredOutput === true && !isRetired;
}

/** Anthropic lists newest first, so the first active model of a line is its newest. */
function arrangeAnthropic(
  models: readonly ProviderModel[],
): StoredProviderModel[] {
  const ledLines = new Set<string>();
  return toStoredModels(models.filter(isStorableClaude), (model) => {
    const { line } = model;
    const isActive = model.lifecycle === ModelLifecycles.ACTIVE;
    if (line === undefined || !isActive || ledLines.has(line)) {
      return false;
    }
    ledLines.add(line);
    return true;
  });
}

/** OpenRouter is listed in its top-weekly order, which the stored order keeps. */
function arrangeOpenRouter(
  models: readonly ProviderModel[],
): StoredProviderModel[] {
  const storable = models.filter(
    (model) => model.supportsStructuredOutput === true,
  );
  return toStoredModels(
    storable,
    (_model, place) => place < OPENROUTER_LEAD_COUNT,
  );
}

function compareNewestFirst(left: ProviderModel, right: ProviderModel): number {
  const byRelease = (right.releasedAt ?? "").localeCompare(
    left.releasedAt ?? "",
  );
  return byRelease === 0 ? left.id.localeCompare(right.id) : byRelease;
}

/** OpenAI states no order and nothing about structured output: stored whole, newest first. */
function arrangeOpenAi(
  models: readonly ProviderModel[],
): StoredProviderModel[] {
  return toStoredModels(models.toSorted(compareNewestFirst), () => false);
}

const ARRANGE_BY_TYPE: Readonly<
  Record<
    ConnectionType,
    (models: readonly ProviderModel[]) => StoredProviderModel[]
  >
> = {
  [ConnectionTypes.ANTHROPIC]: arrangeAnthropic,
  [ConnectionTypes.OPENAI]: arrangeOpenAi,
  [ConnectionTypes.OPENROUTER]: arrangeOpenRouter,
};

/**
 * The rows to store for a provider's list: which models an Operator may
 * pick, in what order, and which lead. A provider that says whether a model
 * answers a schema (Anthropic, OpenRouter) keeps only those that do.
 */
export function arrangeStoredModels(
  type: ConnectionType,
  models: readonly ProviderModel[],
): StoredProviderModel[] {
  return ARRANGE_BY_TYPE[type](models);
}
