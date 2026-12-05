# tools/release: agent notes

## Invariants (enforced, don't weaken)

- **One notes file per release**, `docs/releases/<X.Y.Z>.md` or `<X.Y.Z-rc.N>.md`, version in the filename only. Front matter is exactly three `key: value` lines between `---` fences: `date` (ISO `YYYY-MM-DD`, the tag day), `breaking`, `security` (`true` or `false`). No quotes, no nesting, no indentation, no repeated or other key; the parser is the schema beside it, not a yaml library. A `breaking` file carries an `## Upgrade` heading. Any other file in the directory is a refusal.
- **The stamp edits a clean checkout once; the prune shapes the tarball after the build.** `stamp <version>` refuses a manifest whose version is not the `0.0.0` sentinel, writes the version and keeps every other key, swaps every `image: ghcr.io/idan91/mergebrief:dev` line in `docker-compose.yml` (and refuses a file with none), and touches nothing else. `docker-compose.external-db.yml` is an overlay on that file and names no image, so the stamp leaves it alone; `test/compose-files.test.ts` holds that. `prune-manifest` refuses a manifest still on the sentinel and drops `private` and `dependencies` (the bundle inlines them; the repo keeps them listed so `pnpm audit --prod` still sees them, and a published `workspace:` range would resolve to a public package of the same name). The prune runs after the last pnpm script in `apps/cli`: pnpm reinstalls before a script whose manifest no longer matches the lockfile, which prunes the bundle's inputs and fails the build. Compose files are edited line by line so comments survive; the manifest is re-serialised with two-space indent, which is what prettier writes. Nothing here commits.

## Verification

```sh
pnpm -C tools/release test          # temp trees, one per refusal
pnpm check:releases                 # the gate over docs/releases
pnpm -C tools/release version-json v0.1.0 --out /tmp/version.json && pnpm -C tools/release release-body v0.1.0 --out /tmp/body.md
pnpm -C tools/release stamp 0.1.0 && pnpm -C apps/cli build && pnpm -C tools/release prune-manifest && git diff --stat && git checkout -- apps/cli/package.json docker-compose.yml
```
