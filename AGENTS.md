# Repo-wide agent rules

A pnpm workspace.

- `apps/` holds members that run as their own process or ship as their own binary or site: `web`, `api`, `worker`, `cli`, `docs-site`.
- `packages/` holds code the apps share: `types`, `contract`, `brief-core`, `generators`, `github`, `i18n`, `logging`, `persistence`, `repo-config`.
- `tools/` holds repo-local scripts and the lint plugin. Nothing deployed imports them.
- `apps/api/docs`, `apps/web/docs` and `packages/persistence/docs` hold topic notes. A bare path in one is under its member.

## Gates

- `pnpm lint` runs oxlint, dependency-cruiser, knip, prettier, stylelint and the repo checks. A red gate blocks the PR.
- `pnpm -r --no-bail typecheck` typechecks every member.
- `pnpm -C <member> test` runs one member's tests with its coverage floor. Root `pnpm test` runs only `tools/categorizer`.
- Judge a gate by its exit code, never by its output: `cmd >/dev/null 2>&1; echo $?`.
- Generation-surface changes run the eval harness. The surface: `packages/brief-core/src/generation/prompt/`, the output schema, validators and salvage, the anchored plan and stitch in `packages/brief-core/src/anchoring/` with the diff parsers in `packages/brief-core/src/diff/` that decide them, repo-config injection, and output-affecting adapter defaults. Agents never invoke the harness; they prepare the case selection and its justification, and a human runs and spends. Scoped by default: one `pnpm -C tools/categorizer eval --case <id>` run per case whose properties could plausibly move, never a list, with the report in the PR body. Full suite for prompt-wide or model-bump changes. `--rebaseline` on main only when the surface legitimately moved. The harness never runs in CI; the `eval-presence` workflow only fails a surface PR whose body has neither an `Eval` heading nor an `Eval-harness gate:` skip line. Mechanics in `tools/categorizer/eval/README.md`.
- Never search with a glob that can match a real env file; target `.env.example` and source files explicitly. A filename-list grep still reads contents, and real env files hold live keys. `tools/categorizer/.env` is gitignored; deny your agent reads of it.
- Error messages never carry secrets, tokens or connection strings, and a secret in a log rides as a structured field, redacted by path, never interpolated into `msg`.

## Unattended runs

An unattended agent run never answers its own confirmation questions. Where a step asks the maintainer to decide something, stop there and leave the question pending. Unattended framing widens the batch of work an agent may do; it never widens the set of decisions it may make alone.
