# Repo-wide agent rules

This file and `docs/dev/coding-standards.md` are the canonical repo standards; the root `CLAUDE.md` is a symlink to this file. Rules in both apply to the whole workspace. A rule lives at the level that owns it: member files refine, never restate. A member carries an `AGENTS.md` when it has conventions neither states, plus a pointer `CLAUDE.md` that loads it; a new file adds both, a deleted file removes both.

Every rule in both binds as written, casing and schema placement included. Where a rule names a gate, that gate enforces it, and a red gate blocks the PR. The standards doc opens with the three rules that are judgment calls instead.

`## Debt register` lists the migrations still in flight. A file listed there is not a reason to widen the diff you are already writing: that debt is fixed on its own ticket.

## Workspace

- A value two packages both need moves to the nearest package both already depend on, under a domain subfolder. Shapes, type helpers (`ValueOf`), and `as const` maps for closed vocabularies those packages both need as values go to `packages/types`; domain types stay with their domain. A new package is the exception, not the default, and names its reason.
- CI selects changed packages plus their dependents (`--filter "...[<base>]"` off the real workspace graph). One hole needs a local run before pushing: an agreement that is not a package edge, such as a wire shape a separate service parses.

## Imports and exports

- One import statement per package; no star imports; no aliasing an enum-like map on import; no deep import into another package's internals.
- Import the owner: never re-declare an existing exported type, schema, regex or fixture inline. Shared test fixtures live in test utils.
- Re-export only from a barrel: a file named `index.ts` or `index.tsx` may re-export files inside its own folder. A path that climbs out (`../`) or names another package is not a barrel re-export, even from an `index.ts`. Everywhere else, import from the owner. Passing an imported name on in any other form counts too: an exported alias, `export default`, `export =`, `export import`, a namespace member, an `import()` type, or an empty interface that only extends it. A justified exception carries `// oxlint-disable-next-line house/no-re-export -- <why>` and is argued in the PR. `house/no-re-export` holds it at error.

## Coding standards

`docs/dev/coding-standards.md` holds the code-level rules: file shape, types and values, functions and naming, logging and comments, and review conduct. Read it whole before the first code edit of a task and before any review. Most of its rules have no gate (magic numbers, absence and failure, call nesting), so review is the only check. Before each commit, reread your own diff for the two that are missed most: comments the code does not need, and new type names that do not carry the domain object they belong to.

**Domain terms** live in `CONTEXT.md`, which is too long to read whole. Before naming a domain concept, list every term and retired name with its line (`grep -nE '^(- )?\*\*' CONTEXT.md`), then read only the entry you need.

## Gates

- oxlint is the linter for JS and TS. stylelint in `apps/web` is the linter for SCSS, so a style rule belongs there. A convention oxlint has no native rule for lives in the house JS plugin as a selector rule; user-facing copy is gated by eslint-plugin-i18next loaded through oxlint. Every deterministic rule runs at error, except oxlint's `perf` category, which warns and never fails the gate.
- `.nvmrc` is the one node version: local shells and CI both read it, the Dockerfile's `NODE_IMAGE` default restates it by hand, and `engines` states the range the boundary gate tolerates. A gate run on an out-of-range node fails with a message about the tool, not the requirement.
- Judge a gate by its exit code, never by grepping output (`pnpm lint` short-circuits on `&&`; prettier reports violations as `[warn]`). Run `cmd >/dev/null 2>&1; echo $?`. In stacked work lint each branch bottom-up; a rule can pass at the tip and fail mid-stack.
- Coverage floors ride inside each member's own `pnpm -C <member> test`; root `pnpm test` runs only `tools/categorizer`. Every tested member's vitest config (apps/web's `vite.config.ts`) commits a lines threshold; 75% is the standard. A package still under it carries a temporary floor plus a catch-up ticket. Never lower a floor to absorb a drop. A `v8 ignore` comment needs a stated reason and is reviewed like a lint-disable.
- Generation-surface changes run the eval harness. The surface: `packages/brief-core/src/generation/prompt/`, the output schema, validators and salvage, the anchored plan and stitch in `packages/brief-core/src/anchoring/` with the diff parsers in `packages/brief-core/src/diff/` that decide them, repo-config injection, and output-affecting adapter defaults. Agents never invoke the harness; they prepare the case selection and its justification, and a human runs and spends. Scoped by default: one `pnpm -C tools/categorizer eval --case <id>` run per case whose properties could plausibly move, never a list, with the report in the PR body. Full suite for prompt-wide or model-bump changes. `--rebaseline` on main only when the surface legitimately moved. The harness never runs in CI; the `eval-presence` workflow only fails a surface PR whose body has neither an `Eval` heading nor an `Eval-harness gate:` skip line. Mechanics in `tools/categorizer/eval/README.md`.
- Never search with a glob that can match a real env file; target `.env.example` and source files explicitly. A filename-list grep still reads contents, and real env files hold live keys. `tools/categorizer/.env` is gitignored; deny your agent reads of it.
- Error messages never carry secrets, tokens or connection strings, and a secret in a log rides as a structured field, redacted by path, never interpolated into `msg`.

## Unattended runs

An unattended agent run never answers its own confirmation questions. Where a step asks the maintainer to decide something, stop there and leave the question pending. Unattended framing widens the batch of work an agent may do; it never widens the set of decisions it may make alone.

## Tickets and citations

A `BRIEF-nnn` reference names a ticket on the maintainers' private board. Outside work is tracked in GitHub Issues.

Cite ticket ids, PR numbers and review-round names only in commit messages, PR descriptions and the board. Authored text names a decision by what it decides, never by an ADR number; captured data such as eval fixtures stays as captured. A citation a tracked file truly needs is argued in the PR body.

## Debt register

Reviewer checklist for a standards PR: name the gate you ran and its exit code; report baseline entries retired by policy separately from violations actually fixed; say which owner the remaining debt belongs to; and justify a deviation from one of the three judgment calls in the PR body, never in a source comment.

| Debt | Measure now | Closes on |
| --- | --- | --- |
| Enforced-rule baselines in `oxlint-suppressions.json` | The file's own entries for `house/no-em-dash` and `house/test-title`. `pnpm check:baselines` prints the count and holds the promise | The file is deleted, one edited file at a time under the cleanup-on-edit rule |
| Support-file placement and casing migrations | Existing names are renamed on their own ticket | Their own tickets, not opportunistic diffs |
