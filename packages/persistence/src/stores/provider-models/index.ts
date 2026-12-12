// The stored models, instance-wide and never behind a scope: what each
// provider lists, kept so the api serves an Operator's pick without a key
// and without a call to the provider.
import { and, asc, eq, inArray } from "drizzle-orm";
import { ConnectionStates } from "types/connections";
import { type AppDatabase, type AppDrizzle, internal } from "../../db/handle";
import { connection } from "../../schema/connection";
import { providerModel } from "../../schema/provider-model";
import { LIVE_STATES } from "../connections/consts";
import type { ConnectionRef } from "../connections/types";
import { lockTypeSaves } from "../connections/utils";
import { traceStore } from "../trace-store";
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

/**
 * Whether the checked row's verdict lets its list be stored, read under the
 * type's lock. A live row's own check stores whatever its verdict. A
 * rejected key's list is stored only while the type holds no live key: the
 * key in use keeps the list it can call. A `pending` row was never decided,
 * and a `retired` or deleted one was replaced or removed while its check ran.
 */
async function isListStorable(
  tx: AppDrizzle,
  checked: ConnectionRef,
): Promise<boolean> {
  const [row] = await tx
    .select({ state: connection.state })
    .from(connection)
    .where(
      and(eq(connection.id, checked.id), eq(connection.type, checked.type)),
    );
  if (row === undefined) {
    return false;
  }
  if (LIVE_STATES.includes(row.state)) {
    return true;
  }
  if (row.state !== ConnectionStates.REJECTED) {
    return false;
  }
  const [live] = await tx
    .select({ id: connection.id })
    .from(connection)
    .where(
      and(
        eq(connection.type, checked.type),
        inArray(connection.state, LIVE_STATES),
      ),
    );
  return live === undefined;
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
        if (!(await isListStorable(tx, checked))) {
          return 0;
        }
        await writeProviderList(tx, checked.type, models);
        return models.length;
      });
    },

    async clear(checked) {
      await db.transaction(async (tx) => {
        await lockTypeSaves(tx, checked.type);
        if (await isListStorable(tx, checked)) {
          await writeProviderList(tx, checked.type, []);
        }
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
