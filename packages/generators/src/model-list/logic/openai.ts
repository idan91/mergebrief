import { createOpenAiClient } from "../../adapters/openai";
import { classifyOpenAiError } from "../../adapters/openaiCore";
import { MODEL_LIST_TIMEOUT_MS } from "../consts";
import type {
  ListProviderModelsOptions,
  ModelSource,
  ProviderModel,
} from "../types";
import { answersById, collectPages, isIdentifiedModel } from "../utils";

/** OpenAI's `GET /models`, one response, and `GET /models/{id}`. */
export function createOpenAiModelSource(
  options: ListProviderModelsOptions,
): ModelSource {
  const client = createOpenAiClient({
    apiKey: options.apiKey,
    baseUrl: options.baseUrl,
    fetch: options.fetch,
    maxRetries: options.maxRetries,
  });
  const timeout = options.timeoutMs ?? MODEL_LIST_TIMEOUT_MS;
  return {
    list: async (): Promise<ProviderModel[]> => {
      const first = await client.models.list({ timeout });
      const listed = await collectPages(first);
      return listed
        .filter(isIdentifiedModel)
        .map((model) => ({ id: model.id }));
    },
    retrieve: (model) =>
      answersById(() => client.models.retrieve(model, { timeout })),
    classify: classifyOpenAiError,
  };
}
