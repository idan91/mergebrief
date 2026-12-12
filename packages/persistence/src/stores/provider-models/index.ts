// The stored models, instance-wide and never behind a scope: what each
// provider lists, kept so the api serves an Operator's pick without a key
// and without a call to the provider.
import { asc, eq, sql } from "drizzle-orm";
import type { ConnectionType } from "types/connections";
import { type AppDatabase, type AppDrizzle, internal } from "../../db/handle";
import { providerModel } from "../../schema/provider-model";
import { traceStore } from "../trace-store";
import { PROVIDER_MODEL_INSERT_CHUNK } from "./consts";
import type {
  ProviderModelInput,
  ProviderModelListing,
  ProviderModelStore,
  StoredModel,
} from "./types";

type ModelRow = typeof providerModel.$inferSelect;

function toStoredModel(row: ModelRow): StoredModel {
  return {
    id: row.modelId,
    displayName: row.displayName ?? undefined,
    releasedAt: row.releasedAt ?? undefined,
    retiresAt: row.retiresAt ?? undefined,
    line: row.line ?? undefined,
    lifecycle: row.lifecycle ?? undefined,
    rank: row.providerRank,
    isLead: row.isLead,
  };
}

/** Serializes the replaces of one provider: two that race would both delete, and the second insert would meet the first's rows. */
async function lockProviderList(
  tx: AppDrizzle,
  provider: ConnectionType,
): Promise<void> {
  const lockKey = `provider-model:${provider}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lockKey}))`);
}

async function insertModels(
  tx: AppDrizzle,
  provider: ConnectionType,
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

export function createProviderModelStore(
  handle: AppDatabase,
): ProviderModelStore {
  const db = internal(handle);

  return traceStore("providerModels", {
    async replace(provider, models) {
      if (models.length === 0) {
        return 0;
      }
      await db.transaction(async (tx) => {
        await lockProviderList(tx, provider);
        await tx
          .delete(providerModel)
          .where(eq(providerModel.provider, provider));
        await insertModels(tx, provider, models);
      });
      return models.length;
    },

    async list(provider): Promise<ProviderModelListing> {
      const rows = await db
        .select()
        .from(providerModel)
        .where(eq(providerModel.provider, provider))
        .orderBy(asc(providerModel.providerRank), asc(providerModel.modelId));
      return {
        refreshedAt: rows[0]?.refreshedAt,
        models: rows.map(toStoredModel),
      };
    },
  });
}
