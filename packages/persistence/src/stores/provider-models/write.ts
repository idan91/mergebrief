// The one write of a provider's stored list: the store's checked replace and
// the test seed both put a list in place through it.
import { eq, sql } from "drizzle-orm";
import type { ProviderConnectionType } from "types/connections";
import type { AppDrizzle } from "../../db/handle";
import { providerModel } from "../../schema/provider-model";
import { PROVIDER_MODEL_INSERT_CHUNK } from "./consts";
import type { ProviderModelInput } from "./types";

/** Serializes the replaces of one provider: two that race would both delete, and the second insert would meet the first's rows. */
async function lockProviderList(
  tx: AppDrizzle,
  provider: ProviderConnectionType,
): Promise<void> {
  const lockKey = `provider-model:${provider}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lockKey}))`);
}

async function insertModels(
  tx: AppDrizzle,
  provider: ProviderConnectionType,
  models: readonly ProviderModelInput[],
): Promise<void> {
  // One clock reading for the whole list: `now()` is the transaction's start.
  const rows = models.map((model) => ({
    provider,
    modelId: model.id,
    displayName: model.displayName,
    releasedAt: model.releasedAt,
    retiresAt: model.retiresAt,
    line: model.line,
    lifecycle: model.lifecycle,
    providerRank: model.rank,
    isLead: model.isLead,
    refreshedAt: sql`now()`,
  }));
  for (
    let start = 0;
    start < rows.length;
    start += PROVIDER_MODEL_INSERT_CHUNK
  ) {
    const chunk = rows.slice(start, start + PROVIDER_MODEL_INSERT_CHUNK);
    await tx.insert(providerModel).values(chunk);
  }
}

/** Deletes the provider's rows and inserts `models`, inside the caller's transaction. */
export async function writeProviderList(
  tx: AppDrizzle,
  provider: ProviderConnectionType,
  models: readonly ProviderModelInput[],
): Promise<void> {
  await lockProviderList(tx, provider);
  await tx.delete(providerModel).where(eq(providerModel.provider, provider));
  await insertModels(tx, provider, models);
}
