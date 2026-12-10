import {
  arrangeStoredModels,
  type ProviderModel,
  type StoredProviderModel,
} from "generators";
import type { ProviderModelInput } from "persistence";
import type { ProviderConnectionType } from "types/connections";

function readDate(iso: string | undefined): Date | undefined {
  return iso === undefined ? undefined : new Date(iso);
}

function toInput(model: StoredProviderModel): ProviderModelInput {
  return {
    id: model.id,
    displayName: model.displayName,
    releasedAt: readDate(model.releasedAt),
    retiresAt: readDate(model.retiresAt),
    line: model.line,
    lifecycle: model.lifecycle,
    rank: model.rank,
    isLead: model.isLead,
  };
}

/** The rows a provider's answered list is stored as: its order and lead group decided, its times as dates. */
export function buildStoredList(
  type: ProviderConnectionType,
  models: readonly ProviderModel[],
): ProviderModelInput[] {
  return arrangeStoredModels(type, models).map(toInput);
}
