// One provider call for every reader of a provider's model list: the check
// of a saved key today. It runs on the adapters' own clients, so the key
// goes to the pinned host only, no redirect is followed and no ambient
// account variable is read.
import {
  ProviderConnectionTypes,
  type ProviderConnectionType,
} from "types/connections";
import type { Result } from "types/utils";
import { DEFAULT_ANTHROPIC_MODEL } from "../config/generator-config";
import { GeneratorError, GeneratorErrorKinds } from "../contract/errors";
import { createAnthropicModelSource } from "./logic/anthropic";
import { createOpenAiModelSource } from "./logic/openai";
import { createOpenRouterModelSource } from "./logic/openrouter";
import {
  ModelListFailureKinds,
  type ListProviderModelsOptions,
  type ModelListFailure,
  type ModelSource,
  type ProviderModel,
  type ProviderModelList,
} from "./types";
import { isMissingModelList } from "./utils";

const SOURCE_BY_TYPE: Readonly<
  Record<
    ProviderConnectionType,
    (options: ListProviderModelsOptions) => ModelSource
  >
> = {
  [ProviderConnectionTypes.ANTHROPIC]: createAnthropicModelSource,
  [ProviderConnectionTypes.OPENAI]: createOpenAiModelSource,
  [ProviderConnectionTypes.OPENROUTER]: createOpenRouterModelSource,
};

/**
 * The model a provider's calls use while the instance names none; absent
 * for a provider whose config must name one.
 */
export function findDefaultModel(
  type: ProviderConnectionType,
): string | undefined {
  return type === ProviderConnectionTypes.ANTHROPIC
    ? DEFAULT_ANTHROPIC_MODEL
    : undefined;
}

/**
 * The failure a classified provider error stands for. An error the
 * classifier did not recognize is thrown on: it is no answer of the
 * provider's, and the caller's retry owns it.
 */
function toModelListFailure(classified: unknown): ModelListFailure {
  if (!(classified instanceof GeneratorError)) {
    throw classified;
  }
  const { kind, message } = classified;
  if (kind === GeneratorErrorKinds.AUTH) {
    return { kind: ModelListFailureKinds.KEY_REFUSED, message };
  }
  const isRefusal =
    kind === GeneratorErrorKinds.CONFIG ||
    kind === GeneratorErrorKinds.PROVIDER_SPEND_LIMIT;
  if (isRefusal) {
    return { kind: ModelListFailureKinds.REFUSED, message };
  }
  return { kind: ModelListFailureKinds.UNREACHABLE, message };
}

/**
 * A list with no model in it proves no key: a provider lists at least one
 * for a key it accepts, and a host that answers 200 with a page of its own
 * reads as an empty list.
 */
const EMPTY_LIST_FAILURE: ModelListFailure = {
  kind: ModelListFailureKinds.REFUSED,
  message:
    "the provider answered no model list, so the key was not proved: check the provider's base URL",
};

/** The host serves no model list. Nothing of its answer is kept: a 404 page says nothing about the key. */
const NO_MODEL_LIST_FAILURE: ModelListFailure = {
  kind: ModelListFailureKinds.NO_MODEL_LIST,
  message: "the host answers no model list",
};

async function findModel(
  source: ModelSource,
  listed: readonly ProviderModel[],
  model: string,
): Promise<boolean> {
  if (listed.some((entry) => entry.id === model)) {
    return true;
  }
  return source.retrieve === undefined ? false : source.retrieve(model);
}

/**
 * List the models a key can use on its provider, and say whether
 * `options.model` is one of them. A list that answers proves the key: a
 * refused key is `key-refused`, never a thrown error.
 */
export async function listProviderModels(
  options: ListProviderModelsOptions,
): Promise<Result<ProviderModelList, ModelListFailure>> {
  const source = SOURCE_BY_TYPE[options.type](options);
  let models: ProviderModel[];
  try {
    models = await source.list();
  } catch (error) {
    if (isMissingModelList(error)) {
      return { ok: false, error: NO_MODEL_LIST_FAILURE };
    }
    return { ok: false, error: toModelListFailure(source.classify(error)) };
  }
  if (models.length === 0) {
    return { ok: false, error: EMPTY_LIST_FAILURE };
  }
  if (options.model === undefined) {
    return { ok: true, value: { models } };
  }
  try {
    const modelFound = await findModel(source, models, options.model);
    return { ok: true, value: { models, modelFound } };
  } catch (error) {
    return { ok: false, error: toModelListFailure(source.classify(error)) };
  }
}
