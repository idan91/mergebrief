# packages/persistence: agent notes

The persistence layer for the self-host backend. A change that departs from the rules below is argued in the PR.

## Topic docs

Topic docs under `packages/persistence/docs/` bind as firmly as this file. In this file and its topic docs, `docs/dev/`, `docs/self-host/`, `docs/media/`, root files such as `DESIGN.md`, and paths starting `apps/` or `packages/` are the repo root's. Every other path is under `packages/persistence/`, often written without its `src/` prefix or leading folders; `git ls-files packages/persistence | grep <path>` finds it.

Before editing a source file, run `git grep -n <file name without extension> -- packages/persistence/docs` (for an `index.ts`, its folder's name) and read every doc whose hits name your file. Also read any doc whose trigger below names your work:

- **Schema**: changing anything under `schema/` (a column, CHECK, index or vocabulary value): read `docs/schema.md`.
- **Migrations**: writing a migration that drops, renames, tightens, changes a column type, sets NOT NULL, adds a NOT NULL column with no default or deletes rows, or removing or narrowing a vocabulary value: read `docs/migrations.md`.
- **Ingest and queue**: editing `stores/ingest.ts`, `stores/condition-stamps.ts`, `stores/queue.ts` or the condition-stamp writers in `stores/tenant.ts`, or adding a trigger, an approval or a queued job: read `docs/ingest-and-queue.md`.
- **Generation claims and spend**: editing `stores/generation.ts`, `stores/unmet-conditions.ts`, `stores/utc-day.ts`, `schema/generation.ts` or `schema/generation-attempt.ts` (claims, leases, status transitions, the spend ledger): read `docs/generation.md`.
- **Artifacts**: editing `stores/artifact-store/` or `stores/generation-part/`, or any artifact store (marks, hunk spans, narratives, generation parts, chunk layouts): read `docs/artifacts.md`.
- **Purge**: editing a sweep (`sweep*` in any store or `auth/` module, `auth/credential-sweep.ts`, `auth/credentials.ts`), retention or credential cleanup: read `docs/purge.md`.
- **Boot**: editing `db/` or `version/`, boot, the migration lock or the instance version: read `docs/boot.md`.
- **Testing**: writing or changing a test or anything under `testing/`, or running the real-Postgres suites: read `docs/testing.md`.

## Invariants (enforced, don't weaken)

- Every read filters and every write stamps through the resolved `RowScope`. Per-PR child writes verify the parent `pull_request` belongs to the scope inside the same transaction; owner-world child reads add a `pull_request` semi-join for owner isolation. Credential rows hold no installation and never sit behind a scope: they live in `auth/`, keyed by token hash, grant id or reviewer, and the credential sweeps (`sweepExpiredSessions`, `sweepDeadCredentials`) are instance-wide.
- Every credential transaction locks sessions, then tokens, then grants, and several grants in id order: the browser mint (`mintTokenFromSession`) takes its session `FOR SHARE` first, so a logout either waits for it or refuses it. Within that order, every table's rows lock `FOR UPDATE` in id order wherever one transaction takes several: `deleteSessionsWhere`, `retireGrant`, `deleteUserCredentials` and the sweeps. A new multi-row credential write keeps both orders, or two of them deadlock.
- **Unscoped reads:** `resolveUrlBoxOwner`, the credential reads in `auth/`, user settings by GitHub user id, Instance settings (`stores/instance-settings`), Connections (`stores/connections`), the webhook delivery seen-set, `countStartedRuns` with `readSpendBreakdown`, the instance-wide sweeps and `deleteUserCredentials`. A new one is argued in its PR.
- **A Connection's secret opens only in its own row.** The seal (`stores/connections/seal.ts`) binds the row's `id`, `type`, `host` and `key_ref`: no write moves a sealed secret to another row, or changes one of those columns without sealing the secret again. `list` selects no sealed column and is the only read for a process that opens no secret; `listSealed` is for the process that opens them. `reseal` opens each row under the key it names and seals it again under the current one with the row's own binding, leaving a row that does not open as it is. `saveFirstActive` stores a secret the instance read itself as the type's live row, and nothing while the type holds an `active`, `failing` or `retired` row, under the type's advisory lock, so two boots seal one row. `markFailing` moves only a live row and caps the stored refusal at `CONNECTION_CHECK_ERROR_MAX_LENGTH`; its caller redacts the text first.
- **A Connection changes state only through the store, fenced by row id and state.** `savePending` seals a new `pending` row, deletes the type's older pending and rejected rows and queues the row's check (`addConnectionCheckJob`), all in one transaction under the type's advisory lock; a seal that fails stores and queues nothing. `activate` and `reject` take the same lock, read the row again and move it by the state they found: a `pending` row becomes `active`, retiring the live row it replaces in the same transaction, or `rejected` with its secret deleted; a live row becomes `active` or `failing` and keeps its secret; a row that is gone, `retired` or `rejected` is left alone. `remove` retires the type's live row and deletes its pending and rejected ones. `purgeRetired` deletes a `retired` row only once it is `RETIRED_CONNECTION_RETENTION_MS` old. `findSealed` is the one read of a single sealed row, for the worker's check. The check job's payload holds the row's id and nothing of the secret.

## Migrations

- `drizzle-kit generate` only, never `push` (the `graphile_worker` schema is owned by graphile-worker and must not be managed by drizzle; `drizzle.config.ts` scopes to `public`). Generated SQL under `drizzle/` is append-only; the pre-release squash into `0000_baseline` was a one-off, not a precedent.
- **Expand and contract, every release, majors included.** Release N-1 keeps working beside release N: a schema change that drops, renames or tightens splits into an Expand step in one release and a Contract step in the next release of any kind, patch included. A release that must break the rule is a Breaking release and its notes say so. The same promise covers the graphile job payload (`GenerateJobPayload`: add one release, remove the next) and the HTTP contract (`packages/contract`, additive within a major). `pnpm check:migrations` (inside `pnpm lint`, `scripts/check-contracts.ts`) requires a `-- contracts <release>` first line on a migration that drops, renames, changes a column type, sets NOT NULL, adds a NOT NULL column with no default or deletes rows; recipes are in `docs/migrations.md`.

## Naming

- One scoped exception to verb-first names: Drizzle column-DSL helpers (`tenantColumns()`) stay noun-named, matching Drizzle's own `bigint()`/`text()` register.
