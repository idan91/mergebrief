# tools/oxlint-plugin-house: agent notes

Repo-wide conventions apply (root AGENTS.md); refinements below.

## Map

- `src/index.mjs` is the plugin (`meta.name: "house"`); `src/rules/` holds one file per rule, peers with no barrel, plus two shared helpers: `test-titles.mjs`, the title reader `test-title` and `no-em-dash` share, and `rule-nodes.mjs`, the syntax-node guard.

## Invariants

- A `good` fixture shows the idiom the repo actually wants, not merely a shape the rule tolerates. A string outside the rule's reach (an ignored callee, attribute or key) goes in an `ignored` fixture beside the pair, never in `good`: it proves the rule leaves the string alone, and the code around it is not an idiom. The fixture tree is lint-ignored, so nothing enforces the repo's conventions inside it and review is the only check.
- A rule reads syntax only. Anything needing type information stays prose in root `AGENTS.md` or `docs/dev/coding-standards.md`.
