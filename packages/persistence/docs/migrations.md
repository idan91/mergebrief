# Migrations: expand and contract recipes

## Recipes

- An Expand step adds, copies or widens; a Contract step drops, rewrites or tightens.
- Default shape: never rename; add the new column, read new-with-fallback-to-old for one release, drop the old one next release.
- A true rename that needs live writes copied gets a sync trigger in the Expand step, dropped in the Contract step.
- A CHECK tightening accepts both values in Expand and rewrites then tightens in Contract.
- Adding a vocabulary value is a map change plus a generated migration. Its constraint drop needs no `-- contracts` line when the file carries `-- widens <name>` and re-adds a CHECK under that name; review, not the gate, judges that the new CHECK widens.
- Which recipe fits is decided case by case in the PR description; a rename is never banned.
