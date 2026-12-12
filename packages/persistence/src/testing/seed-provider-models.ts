import type { ProviderConnectionType } from "types/connections";
import { type AppDatabase, internal } from "../db/handle";
import type { ProviderModelInput } from "../stores/provider-models/types";
import { writeProviderList } from "../stores/provider-models/write";

/**
 * Put `models` in place of the provider's stored list with no check behind
 * it, as a list an earlier check stored.
 */
export async function seedProviderModels(
  handle: AppDatabase,
  provider: ProviderConnectionType,
  models: readonly ProviderModelInput[],
): Promise<void> {
  await internal(handle).transaction(async (tx) => {
    await writeProviderList(tx, provider, models);
  });
}
