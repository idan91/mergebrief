import {
  ProviderConnectionTypes,
  ModelLifecycles,
  type ProviderConnectionType,
} from "types/connections";
import {
  OPENROUTER_LEAD_COUNT,
  STORED_MODEL_TEXT_MAX_LENGTH,
  STORED_MODELS_MAX,
} from "../consts";
import type { ProviderModel, StoredProviderModel } from "../types";

type MarkLead = (model: ProviderModel, place: number) => boolean;

// A control character, or half of a surrogate pair standing alone.
const UNSTORABLE_CHARACTER = /[\p{Cc}\p{Cs}]/u;

/**
 * Whether the store can hold a provider's text as it is: some of it, no
 * more than the store keeps, and no character the database changes or
 * refuses. Postgres refuses a NUL, and the driver turns a lone surrogate
 * into U+FFFD, so two ids could become one. Either fails the whole list's
 * write.
 */
function isStorableText(text: string): boolean {
  const hasStorableLength =
    text.length > 0 && text.length <= STORED_MODEL_TEXT_MAX_LENGTH;
  return hasStorableLength && !UNSTORABLE_CHARACTER.test(text);
}

function keepStorableText(text: string | undefined): string | undefined {
  const isStorable = text !== undefined && isStorableText(text);
  return isStorable ? text : undefined;
}

/**
 * The listed models the store can hold: one whose id it cannot is left
 * out, and a name or line it cannot is left off its model.
 */
function keepStorable(models: readonly ProviderModel[]): ProviderModel[] {
  return models
    .filter((model) => isStorableText(model.id))
    .map((model) => ({
      ...model,
      displayName: keepStorableText(model.displayName),
      line: keepStorableText(model.line),
    }));
}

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
  const kept = dropRepeatedIds(models).slice(0, STORED_MODELS_MAX);
  return kept.map((model, rank) => ({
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
    const leadsItsLine = line !== undefined && isActive && !ledLines.has(line);
    if (!leadsItsLine) {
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
    ProviderConnectionType,
    (models: readonly ProviderModel[]) => StoredProviderModel[]
  >
> = {
  [ProviderConnectionTypes.ANTHROPIC]: arrangeAnthropic,
  [ProviderConnectionTypes.OPENAI]: arrangeOpenAi,
  [ProviderConnectionTypes.OPENROUTER]: arrangeOpenRouter,
};

/**
 * The rows to store for a provider's list: which models an Operator may
 * pick, in what order, and which lead. A provider that says whether a model
 * answers a schema (Anthropic, OpenRouter) keeps only those that do. The
 * text is a provider's, or a gateway's standing in for one, so only what
 * the store can hold goes in, and no more than `STORED_MODELS_MAX` models.
 */
export function arrangeStoredModels(
  type: ProviderConnectionType,
  models: readonly ProviderModel[],
): StoredProviderModel[] {
  return ARRANGE_BY_TYPE[type](keepStorable(models));
}
