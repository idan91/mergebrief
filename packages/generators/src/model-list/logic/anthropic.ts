import {
  classifySdkError,
  createAnthropicClient,
} from "../../adapters/anthropic";
import { ANTHROPIC_PAGE_LIMIT, MODEL_LIST_TIMEOUT_MS } from "../consts";
import type {
  ListProviderModelsOptions,
  ModelSource,
  ProviderModel,
} from "../types";
import { answersById, collectPages, isIdentifiedModel } from "../utils";

/** Anthropic's `GET /v1/models`, paged by `after_id`, and `GET /v1/models/{id}`, which also answers an alias. */
export function createAnthropicModelSource(
  options: ListProviderModelsOptions,
): ModelSource {
  const client = createAnthropicClient({
    apiKey: options.apiKey,
    baseUrl: options.baseUrl,
    fetch: options.fetch,
    maxRetries: options.maxRetries,
  });
  const timeout = options.timeoutMs ?? MODEL_LIST_TIMEOUT_MS;
  return {
    list: async (): Promise<ProviderModel[]> => {
      const first = await client.models.list(
        { limit: ANTHROPIC_PAGE_LIMIT },
        { timeout },
      );
      const listed = await collectPages(first);
      return listed.filter(isIdentifiedModel).map((model) => ({
        id: model.id,
        displayName: model.display_name,
      }));
    },
    retrieve: (model) =>
      answersById(() => client.models.retrieve(model, {}, { timeout })),
    classify: classifySdkError,
  };
}
