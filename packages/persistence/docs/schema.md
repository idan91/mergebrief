# Schema: CHECKs, vocabularies, column types and indexes

## CHECKs and vocabularies

- **`GenerationFailureCodes` is the widest map-plus-migration lockstep.** It is the DB-stored failure vocabulary (distinct from the store-internal `GenerationErrorCodes`), so a new code needs FOUR changes together: the `as const` map in `packages/types/src/generations.ts`, a CHECK migration, and in `packages/i18n` a `generationError.<code>` template and an `entryComment.failed.reason.<code>` sentence (`packages/i18n/test/catalog.test.ts` holds the reasons to the map). `apps/web` imports the map from `types` and drops a code its bundle predates (`dropInvalidKeys`), rendering the generic failed line.
- **`ModelLifecycles` (`packages/types/src/connections.ts`) is a map plus a CHECK on `provider_model`**, whose `provider` CHECK reads `ConnectionTypes`: a new lifecycle or Connection type is a map change and a generated migration that widens both tables' CHECKs. `lifecycle` is null where the provider does not say.
- **`ConnectionTypes` and `ConnectionStates` (`packages/types/src/connections.ts`) are each a map plus a CHECK on `connection`.** A new type or state is a map change and a generated migration that widens the CHECK. `connection_sealed_secret_check` and `connection_retired_at_check` tie a column to one state, and the three partial unique indexes read the state names, so a new state says which of them it joins.

## Column types

A column SQL reads, filters or orders takes its native type (`text[]`, `jsonb`, an integer). A JSON document read whole is `text` through `jsonDocument` (`schema/columns.ts`) with an `IS JSON` CHECK, behind its Zod schema: artifact bodies, `repo_config`, `hunk_span.spans`. `jsonDocument` replaces NUL and lone surrogates at write, so a `::jsonb` cast reads every stored row. A new query on a value inside a document gives the value its own column, then an expression index on the cast; `jsonb` only once searching arbitrary fields is a product feature.

## Indexes

An index earns its place by serving a per-request read on a non-key column or a sweep that deletes by a timestamp range. Every foreign key column also leads an index: a parent delete scans the child for it, and the sweeps delete parents in bulk (`test/schema.test.ts` holds this). Admin and one-off reads seq-scan: at self-host scale the write cost on append-heavy tables outweighs them.
