# apps/api: agent notes

This app owns its own process. Its composition roots, the only files that read env or construct a database, are `src/main.ts`, `src/migrate.ts` and `src/instrument.ts`; `createApp(deps: AppDeps)` takes everything else injected. Each root loads `apps/api/.env`, then the workspace root's `.env` (`src/boot/env-file.ts`); a value already set is kept, so the shell wins, then the nearer file. With `MERGEBRIEF_CONFIG` unset, `src/main.ts` names the workspace root's `mergebrief.config.yaml` in it when that file exists (`applyDefaultConfigPath`). `src/main.ts` is the startup wiring (`pnpm start`, the compose `api` service), and it serves the top-level `/healthz` and `/readyz` ahead of the `/api` mount. `apps/web` proxies `/api/*` here and holds no credentials. `src/migrate.ts` is the second entry (`pnpm migrate`, `docker compose run --rm api migrate`): it loads only the database and `SERVER_VERSION` through `src/boot/`, then `runMigrate` applies the app schema with auto-migrate forced on and the queue schema, inside persistence's migration lock as boot does (`ensureAppSchema`'s `migrateQueue`), and exits 1 on any config error. Boot's check-only refusal names that command when `MERGEBRIEF_RUNTIME` marks the image, the checkout command otherwise. `src/instrument.ts` is the telemetry composition root: preloaded with `--import` ahead of `main.ts` (`pnpm start`, the image), it reads the `OTEL_*` config only and starts `logging/tracing`; `main.ts` stops it last on shutdown.

## Topic docs

Topic docs under `apps/api/docs/` bind as firmly as this file. In this file and its topic docs, `docs/dev/`, `docs/self-host/`, `docs/media/`, root files such as `DESIGN.md`, and paths starting `apps/` or `packages/` are the repo root's. Every other path is under `apps/api/`, often written without its `src/` prefix or leading folders; `git ls-files apps/api | grep <path>` finds it.

Before editing a source file, run `git grep -n <file name without extension> -- apps/api/docs` (for an `index.ts`, its folder's name) and read every doc whose hits name your file. Also read any doc whose trigger below names your work:

- **Wire error codes**: touching `shared-errors/` or `error-response.ts`, adding a code (the recipe), or mapping a controller failure or a GitHub denial to a thrown `ApiError`: read `docs/error-codes.md`.
- **Domain layout**: adding a route domain, an operation module, a handler or a controller, or converting a domain: read `docs/domain-layout.md`.
- **Repo gate**: touching `access/` outside `session-layer.ts`, `session-credential.ts` and `instance-access.ts`, adding a route under `/repos/:repoId`, binding GitHub for a route, or touching the operator PAT, the per-PR row world or a mutation's fresh re-resolve: read `docs/repo-gate.md`.
- **Sessions**: touching `access/session-layer.ts`, `access/session-credential.ts`, `access/instance-access.ts` or `routes/auth/`; adding a route that queues a paid run, mints a credential or serves a cookie principal outside `sessionLayer`; touching instance access, the cookie same-origin check, token refresh or rotation, a grant's revoke, or a path that deletes a session or revokes an API token: read `docs/sessions.md`.
- **Operations**: touching `product-operations/` other than `audit.ts`, adding or renaming an operation, or changing a policy field or the refusal order: read `docs/operations.md`.
- **Audit**: touching `product-operations/audit.ts` or the audit stamp in `error-response.ts`, adding a route that acts on a row or collapses a refusal into a 404, or changing what an audit row holds: read `docs/audit.md`.
- **Instance settings**: touching `instance-settings/`, or adding a route that saves an Instance setting: read `docs/instance-settings.md`.
- **Webhook**: changing `routes/webhook.ts`, an event's ingest or kind, the seen-set or the generate job key: read `docs/webhook.md`.
- **Diff read**: changing `read-diff`, its cache, or the span thread: read `docs/diff-read.md`.
- **Submit**: changing the review submit or post-now flow: read `docs/submit.md`.

## Invariants (enforced, don't weaken)

- **`no-store` on every response of a gated route**, error paths included; it is all per-viewer state (success responses set it explicitly; every error path inherits it from `createErrorHandler`, `src/shared-errors/on-error.ts`, wired via `app.onError`).
- **A route or middleware throws; it never builds an error body.** Every expected failure exits as a THROW of an `ApiError` subclass (`src/shared-errors/`), sanitized via `onError`. `buildErrorResponse` (`src/error-response.ts`) is the ONE producer of `{ error, code }` bodies; only the `onError` handlers call it. The OAuth callback is the exception: a browser navigation, so every failure redirects home with `SIGN_IN_FAILURE_PARAM` instead of an error body, or to `SIGN_IN_END_PATH` for a sign-in started in the separate window.
- **One audit emit, at the choke point** (`src/product-operations/audit.ts`). Never hand-place an emit in a route.
- **Deterministic 400s are an FE contract.** Anything a route rejects deterministically (caps, shape refines) must be mirrored client-side with recoverable copy. The FE resubmits the same state, so an unmirrored deterministic 400 is an unrecoverable loop (see `apps/web/docs/mutations.md`). Corollary: validate that every ACCEPTED payload is representable by its own degradation path (the fold-budget refine).
- **GitHub rides a binding.** Every user-token GitHub call rides a binding from `AuthDeps.bindReviewerGitHub` or `AuthDeps.bindOperatorGitHub`; `main.ts` injects `github`'s, `buildAuthDeps` binds them over the throttle-off test octokit, and a fake suite passes the `github/testing` fake's. Nothing under `src/` constructs an octokit or mocks `github`; hand-rolled refresh locals and attempt counters are banned.
- **Hono's context parameter is `c`** in every handler and middleware, the framework's idiom and the one exception to the rule against one-letter locals (`docs/dev/coding-standards.md`, Types and values).

## Verification

- Tests: full-URL wire suites stay in `test/` (the byte-identity proof); unit tests colocate (`controller.test.ts`, `logic/x.test.ts`). The tell is whether the file drives the composed app from `createApp`; a colocated test may call `request` on a bare Hono app it builds itself. A few unit suites still sit in `test/` (`ttl-cache`, `update-check`, `pr-view`, `operator-gate`, `product-operations`, and `session/` apart from its `read` and `writes` suites).
- `test/refresh-postgres.test.ts` and `test/migrate-race-postgres.test.ts` are the real-Postgres suites: each reads `MERGEBRIEF_TEST_POSTGRES_URL`, skips locally when unset and fails under `CI`.
