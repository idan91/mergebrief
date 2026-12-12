// The stored models, instance-wide and never behind a scope: what each
// provider lists, kept so the api serves an Operator's pick without a key
// and without a call to the provider.
import { and, asc, eq, inArray } from "drizzle-orm";
import { type AppDatabase, type AppDrizzle, internal } from "../../db/handle";
import { connection } from "../../schema/connection";
import { providerModel } from "../../schema/provider-model";
import type { ConnectionRef } from "../connections/types";
import { lockTypeSaves } from "../connections/utils";
import { traceStore } from "../trace-store";
import { LANDED_VERDICT_STATES } from "./consts";
import type {
  ProviderModelListing,
  ProviderModelStore,
  StoredModel,
} from "./types";
import { writeProviderList } from "./write";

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

/** Whether the checked row is still one its check's verdict moved, read under the type's lock. */
async function hasLandedVerdict(
  tx: AppDrizzle,
  checked: ConnectionRef,
): Promise<boolean> {
  const [row] = await tx
    .select({ id: connection.id })
    .from(connection)
    .where(
      and(
        eq(connection.id, checked.id),
        eq(connection.type, checked.type),
        inArray(connection.state, LANDED_VERDICT_STATES),
      ),
    );
  return row !== undefined;
}

export function createProviderModelStore(
  handle: AppDatabase,
): ProviderModelStore {
  const db = internal(handle);

  return traceStore("providerModels", {
    async replace(checked, models) {
      if (models.length === 0) {
        return 0;
      }
      return db.transaction(async (tx) => {
        // The type's lock first, as every verdict takes it: a save, a pass or
        // a remove that would retire the row waits for this write or has
        // already made the row one whose list is not stored.
        await lockTypeSaves(tx, checked.type);
        if (!(await hasLandedVerdict(tx, checked))) {
          return 0;
        }
        await writeProviderList(tx, checked.type, models);
        return models.length;
      });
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
