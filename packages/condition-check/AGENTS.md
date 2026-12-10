# packages/condition-check: agent notes

The check a push meets before it triggers a Brief: the facts GitHub reports on a pull request, judged against the effective trigger conditions. The worker runs it on every gated push (`apps/worker/docs/pre-claim-gates.md`) and the api runs it behind Try a pull request (`apps/api/docs/instance-settings.md`), so both answer alike. It is a package of its own because no package both apps depend on can hold it: `github` holds primitives and composes none, `generators` imports only `types`, and `brief-core` would cycle through `generators`.

Repo-wide conventions apply (root AGENTS.md); refinements below.

## Invariants (enforced, don't weaken)

- **No I/O of its own.** The caller hands in the GitHub reads (`ConditionReads`, bound to one pull request), the pull request as GitHub answered it and the stamps its row holds. Nothing here opens a database, binds a credential or writes a row: holding, stamping and the Entry stay with the worker.
- **A failed read is an answer, never a throw.** `readHeadReports` answers a `Result`: a refused check-run or status read is the permission missing, any other failure is the first read that failed, for the caller to classify.
- **persistence only as types** (`ConditionStamps`), as the dependency rules hold.
