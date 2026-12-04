# Test databases

- A test file shares one PGlite instance (`registerSharedPglite` in `test/helpers.ts`), which resets rows only; a test that alters the schema or replaces `add_job` takes its own.
- Run the real-Postgres suites against a throwaway container, never the development database: `docker run --rm -d -p 55433:5432 -e POSTGRES_PASSWORD=throwaway postgres:17-alpine`, then `MERGEBRIEF_TEST_POSTGRES_URL=postgres://postgres:throwaway@127.0.0.1:55433/postgres pnpm -C packages/persistence test`.
- Optional real-Postgres migration smoke: `docker compose up -d postgres`, then `DATABASE_URL=postgres://mergebrief:mergebrief@127.0.0.1:5432/mergebrief pnpm -C packages/persistence migrate`.
