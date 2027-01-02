import type { ProviderModelView, ProviderModelsView } from "contract";
import type { ProviderModelStore, StoredModel } from "persistence";
import type { ProviderConnectionType } from "types/connections";
import type { Mutable } from "types/utils";
import { rankModels } from "./logic/rank-models";
import type { ModelsPageInput } from "./types";

function toModelView(
  model: StoredModel,
  isGrouped: boolean,
): ProviderModelView {
  const view: Mutable<ProviderModelView> = {
    id: model.id,
    isLead: isGrouped && model.isLead,
  };
  if (model.displayName !== undefined) {
    view.displayName = model.displayName;
  }
  return view;
}

/**
 * One page of a provider's stored models: the list as it opens, or the
 * models the typed text matches, best first. Read from the rows the worker
 * stored; the provider is never asked here.
 */
export async function listModels(
  store: Pick<ProviderModelStore, "list">,
  provider: ProviderConnectionType,
  page: ModelsPageInput,
): Promise<ProviderModelsView> {
  const listing = await store.list(provider);
  const ranked = rankModels(listing.models, page.text);
  const end = page.offset + page.limit;
  const items = ranked.models
    .slice(page.offset, end)
    .map((model) => toModelView(model, ranked.isGrouped));
  const total = ranked.models.length;
  return {
    refreshedAt: listing.refreshedAt?.toISOString() ?? null,
    hasList: listing.models.length > 0,
    items,
    nextOffset: end < total ? end : null,
  };
}
