# apps/web: agent notes

## Topic docs

Topic docs under `apps/web/docs/` bind as firmly as this file. In this file and its topic docs, `docs/dev/`, `docs/self-host/`, `docs/media/`, root files such as `DESIGN.md`, and paths starting `apps/` or `packages/` are the repo root's. Every other path is under `apps/web/`, often written without its `src/` prefix or leading folders; `git ls-files apps/web | grep <path>` finds it.

Before editing a source file, run `git grep -n <file name without extension> -- apps/web/docs` (for an `index.ts` or `index.tsx`, its folder's name) and read every doc whose hits name your file. Also read any doc whose trigger below names your work:

- **Data**: touching `data/request/` or a feature's `queries.ts` or `transport/`, adding or changing an API read or write, a query builder or a zod parser, or writing a route test that seeds the query cache: read `apps/web/docs/data.md`.
- **Mutations**: touching `features/review/session/` or a feature's `writes.ts`, `mutations.ts` or `transport/`; adding or changing any write a user action fires, to `apps/api` or GitHub; a component, hook or store that shows a write's pending state or outcome, or a record the server owns; or mirroring an API rejection client-side: read `apps/web/docs/mutations.md`.
- **Components**: writing or editing a component, a hook or any JSX, placing state, adding a `data-*` attribute, or touching the version notice: read `apps/web/docs/components.md`.
- **Placement**: adding, moving or importing a file, or writing a test helper: read `apps/web/docs/placement.md`.
- **Styling**: writing or editing any `.scss` file, a token, or a brand asset: read `apps/web/docs/styling.md` and the root `DESIGN.md`.

## Composition root

- `src/serve.ts` is the production process (`docker-entrypoint.sh web`): srvx over `dist/`, with the host check and the shutdown drain in `src/server/serve/`. `src/instrument.ts` is its telemetry preload (`--import` ahead of `serve.ts`), which starts `logging/tracing` from the `OTEL_*` config; `vite dev` runs without it. `vite preview` is never the production server.
- This tier holds NO credentials and no database: `/api/*` is proxied to the API process, and SSR reaches it through the same transport so a render meets the same authorization the browser would.

## Edge contracts

- **apps/web runs no server functions for data.** A read or write the app needs is an `apps/api` route reached through a named function over `data/request`'s `request` / `requestText`; a dev-only surface is a dev-only API route. Never reach persistence from a server function: that would be a second enforcement path. `src/server/` is app-wide infrastructure only (env, logger, API transport, health, the refused paths). Lint bans `createServerFn` in `apps/web/src`.
- **JSON from the API or storage parses through a zod schema** in the owning feature's `schemas.ts`.
- **Error components render a curated mapper** (`briefErrorDetail` / `prBriefErrorDetail`), NEVER `error.message`: even an `ApiError`'s embeds the request path. Messages reflecting caller input (a pasted URL) are curated too: they land in a `role="alert"`.
- Copy: every `.ts` and `.tsx` literal that is sentence-shaped or Capitalised lives in the `packages/i18n` catalog; the copy lint holds it in `all` mode, and `house/no-shout-case-copy` holds the SHOUT_CASE consts i18next skips. A component reads `useTranslation()`; a pure helper takes a `TFunction` first parameter; a data structure stores a `TranslationKey` and resolves at render. The wire carries a code, never a sentence. `.oxlintrc.json` lists the files whose copy stays English by shape; repo-authored strings passed through verbatim (`criteria`/`implication`) stay English too.
- The browser gets the catalog in parts: the root part on every page, and the Settings and Brief parts with their routes (`i18n/catalog-parts/consts.ts`). Each part carries every locale file the i18n package holds, and a key a locale lacks falls back to English. A page's part registers itself as its module loads (`vite.catalog-parts.ts`), so a built file that carries a part has its text in place. A component a route renders by itself (its page, its error screen, its not-found screen) calls the part's `add*Catalog` when it reads a key of that part: the call is what puts the part in that component's own file. One that reads root keys alone, as the error screens do, calls none and downloads no part. A key ships with the root until a part takes its subtree, and `pnpm -C apps/web build` fails when a built file reads a part that the files loaded with it do not carry; the unit tests read the whole catalog and cannot see it.

## Logging

- Isomorphic and shared client/server modules INJECT their log sink (a narrow `{ warn }`/`{ error }` interface `packages/logging`'s `Logger` satisfies); they never import `server/logger` (`server-only`). No sink = silent, which is correct client-side only (a browser has no operator). EVERY server-side caller passes one; `data/ssrWarnSink`'s `getSsrWarnSink()` is the resolver for call sites that run on both sides. Forgetting it is silent by construction: a review checkpoint, not a lint error.
- **Hoist singleton accessors** (`getServerLogger()` and kin): assign once at module scope, or once per composition function, and use the const at every call site. Deferring construction is only justified when the accessor cannot do its own env lookup internally (the `ssrWarnSink` isomorphic path stays lazy by design).

## Every change

- **Never gate behaviour on how a visually identical mode was entered.** If two states look the same, a behavioural difference between them is indistinguishable from a bug. Key behaviour on the visible state, or make the modes visibly distinct. When the same defect is reported a third time after two verified fixes, question the design rather than the code.
- **Every interactive change declares its accessibility contract** before review, not during: where focus lands, how async outcomes are announced, targets ≥ 24px.

## Verification

`pnpm -C apps/web build` is required for an isomorphic or server-only change because TanStack Start's `import-protection` plugin statically denies any CLIENT-graph edge reaching `@tanstack/react-start/server-only`, dynamic `import()` and unreachable `typeof window` branches included, and ONLY `build` fails such a graph (typecheck, test, and lint all pass it). Reach server-only code from an isomorphic module via `createIsomorphicFn().server(...)` with the import inside the branch (`data/apiFetch.ts`, `data/ssrWarnSink.ts` are the templates); a read that must stay synchronous may import statically when only that branch uses the import (`diff-view-storage.ts`).

## Tests

No vitest globals in this repo, so `@testing-library/react` never registers its own cleanup; `src/test/setup.ts` registers `afterEach(cleanup)` for every DOM test file, so a test needs none of its own. Component/hook tests need the `// @vitest-environment jsdom` pragma.
