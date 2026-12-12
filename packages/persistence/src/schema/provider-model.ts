// `provider_model`: the models an Operator picks from, one row per model per
// provider. Instance-wide, like `connection`. The worker replaces a
// provider's rows whole from the provider's own list, so a row is never
// edited in place and `refreshed_at` is one time for the whole list.
import {
  boolean,
  check,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import {
  ProviderConnectionTypes,
  ModelLifecycles,
  type ProviderConnectionType,
  type ModelLifecycle,
} from "types/connections";
import { differsFrom, isNullOrOneOf, isOneOf } from "./checks";

export const providerModel = pgTable(
  "provider_model",
  {
    provider: text("provider").$type<ProviderConnectionType>().notNull(),
    modelId: text("model_id").notNull(),
    displayName: text("display_name"),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    /** The provider's own word for the model's family; the vocabulary is the provider's and grows. */
    line: text("line"),
    lifecycle: text("lifecycle").$type<ModelLifecycle>(),
    retiresAt: timestamp("retires_at", { withTimezone: true }),
    /** The model's place in the provider's stored order, from 0. */
    providerRank: integer("provider_rank").notNull(),
    /** Whether the model sits in the group the list opens on. */
    isLead: boolean("is_lead").notNull(),
    refreshedAt: timestamp("refreshed_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({
      name: "provider_model_pkey",
      columns: [table.provider, table.modelId],
    }),
    check(
      "provider_model_provider_check",
      isOneOf(table.provider, Object.values(ProviderConnectionTypes)),
    ),
    check("provider_model_model_id_check", differsFrom(table.modelId, "")),
    check(
      "provider_model_lifecycle_check",
      isNullOrOneOf(table.lifecycle, Object.values(ModelLifecycles)),
    ),
  ],
);
