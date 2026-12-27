# packages/github: agent notes

The GitHub client package: Zod-parsed env config, GitHub App + reviewer-OAuth authentication, typed webhook verification/parsing, and the REST + GraphQL **primitives** the rest of the system composes (Entry-comment ops, repo/PR/diff fetch, review submit, the conversation primitive). All API failures funnel through the single sanitization chokepoint in `src/errors.ts` (`mapRequestError` / `mapGraphqlError`).

Deliberately NOT here: the event→state mapping / enqueue / tenant writes: a different package composes these primitives.

Repo-wide conventions apply (root AGENTS.md); refinements below.

## Map

What the layout can't show:

- HMAC verification is raw-body and constant-time (`webhook/verify.ts`).
- `operations/repo-file.ts` reads with ref unset = default branch (the trust rule).
- `operations/collaborators.ts` lists with affiliation ALL (org/team-granted included).
- `operations/mentions/` reads only on the reviewer token, so nobody GitHub hides from the viewer is suggested. Teams need the org permission Members read; an installation that has not approved it answers forbidden.
- `operations/installation/` holds the reads that confirm an installation event: presence on the App's own JWT (a deleted installation cannot mint; 404 reads `gone`, a suspended one reads `present`) and `listInstallationRepoIds` on the installation binding, paginated to exhaustion. Both ask GitHub once, no retry, under `CONFIRMATION_READ_TIMEOUT_MS`; a timeout is `request-failed`, never `gone`. A refused mint surfaces inside the call as `not-found` (octokit mints lazily).
- `operations/person.ts` looks a person up by exact login on the viewer's token. Only an account of type `User` answers; nobody, an organization and a bot all read `undefined`, so a caller cannot store an id that is no person's.
- `operations/app-installations.ts` lists the accounts the App is installed on, on the App's own JWT and under one deadline: every installation, suspended ones included, not one viewer's share. An enterprise and a gone account carry no id an allowed list can match and are left out.
- `operations/collaborator-permission/` reads a user's effective permission on one repository while a webhook delivery waits: once, no retry, under `CONFIRMATION_READ_TIMEOUT_MS`. GitHub folds `maintain` into `write` and `triage` into `read`.
- `auth/app.ts` asks for every installation token once, under `MINT_TIMEOUT_MS`, through the App Octokit's `request.fetch` and a `before` hook: auth-app shares one pending mint per installation until its POST settles, so a hung or retried mint would hold every later call on that installation.
- `operations/partial-data.ts` reads the data octokit's throw still carries for an aliased query; a NOT_FOUND alias is an answer, not a failure.
- `operations/issue.ts` reads with `redirect: "manual"`: the 301 a transferred issue or a renamed repository's old name answers reads `not-found` unfollowed on every binding, so no caller's repository bound is checked against one repo while the body comes from another.
- `operations/status-checks/` reads a commit's check runs (`filter: all`, reruns included) and statuses, and a branch's ruleset-required checks (`GET /rules/branches/{branch}`; classic branch protection is not read). GitHub Free's 403 on a private repository's rules read, told by its message, reads as nothing required.
- `operations/repo-visibility.ts` reads a repository's visibility by name for every binding's `fetchRepositoryVisibility`; an answer without `visibility` reads it from `private`.
- `client/operator-owner.ts` asks GitHub once, under `OWNER_LOOKUP_TIMEOUT_MS`, whose the URL fallback token is (`GET /user`), for the worker's Connection check. `isTokenRefusal` reads a 401, a non-rate-limit 403 or a 404 as a refusal; any other failure is no verdict. The token itself is a Connection: `OperatorTokenSource` is the shape both apps open it through, per call, and this package holds and reads no token of its own. A 401 on it calls `onRefused` (`bindOperatorGitHub`'s option, `OperatorReads.onRefused` in the reviewer binding's fallback), which the apps wire to `reportRefused`.

## Invariants (enforced, don't weaken)

- **No DB imports.** This package never imports `drizzle-orm`, `pg`, or any query surface from `persistence` at runtime. The sole exception is **type-only** imports of branded ids (e.g. `InstallationId`), `import type { InstallationId } from "persistence"`, used to keep id types aligned across packages without pulling in the DB layer. `Result`/`ValueOf` come straight from the zero-dependency `types` package.
- **`loadConfig(env)` takes an explicit env map** and returns `Result`. The composition roots, `apps/api/src/main.ts` (through its `src/boot/`) and `apps/worker/src/main.ts`, decide when and what to read.
- **`ConfigError.issues` lists `field: reason` only**, never the offending value: the private key, webhook secret and OAuth client secret are all credentials.
- **No hand-rolled JWT/token minting.** App-JWT signing and installation access-token minting/caching are owned by `octokit`'s `App` class (`@octokit/auth-app` under the hood). This package configures it, it never re-implements it.

## GitHub wire facts (bitten-by; keep in mind when touching primitives)

- **A submit is three GitHub objects, not one POST.** REST create-review with no event and no comments opens a PENDING review (numeric id for persistence, node id for GraphQL); a GraphQL `addPullRequestReviewThread` field per comment, LINE and FILE alike, attaches to it; GraphQL `submitPullRequestReview` publishes it with the event and body. REST's grouped `comments[]` silently drops `subject_type`, so a FILE comment can only land through the thread mutation. `body` is REQUIRED for the `REQUEST_CHANGES` event.
- **A rejected anchor arrives two ways.** HTTP 200 with `thread: null`, or a thrown GraphQL error whose entry is typed `UNPROCESSABLE` (the shape GitHub uses for a path or line outside the diff); `src/operations/review-thread.ts` answers the `anchor-rejected` code for both and the sanitized code for everything else, so a caller can fold one comment without treating a transport failure as a rejection. Where several threads share a request, the GraphQL specification has the fields run in order and puts the rejected one in the error entry's `path`, beside the threads that landed; an answer of any other shape reads as a failure, never as a rejection. A GitHub refusal is always a `GitHubApiError` told apart by `code`; an operation that classifies a 422 sets the code (`anchor-rejected`, `unknown-commit`, `pending-review-exists`), never a side field.
- **A request that attaches several threads can be applied in part.** A rate limit or a timeout met part way leaves the first threads attached, so `addPullRequestReviewThreads` sets `replayOnRateLimit: false` and a caller deletes the review after any failure. A rate limit comes back with `retryAfterSeconds`, the wait GitHub named, for the caller to decide on. GraphQL also answers one with status 200, which octokit throws as a plain error; `mapGraphqlError` reads both as `rate-limited`. GitHub ends a request it has worked on for 10 seconds, which bounds how many threads one can carry.
- **A pending review is read back in one query.** `readPendingReviewThreads` asks for the review's comments and for the threads by id. GitHub documents no order for either, so order comes from the comments' `fullDatabaseId`. It reads the `original*` lines, because a push while the review is pending moves the current ones or clears them.
- **One PENDING review per user per PR.** A pending review left behind by a crash between create and submit makes the next create 422 (`pending-review-exists`). GitHub shows a pending review only to its author, so with the viewer's token any PENDING entry in the review list is theirs; ownership is not consent, so a caller reads its comments first (`listPendingReviewComments`) and deletes only one that holds nothing but what it sent (`src/operations/review-pending.ts`). That read fails at once on a rate limit instead of waiting it out, because a submit asks while it holds a claim. DELETE on one already gone is a 404 and folds to ok.
- **422 bodies are unstable**: the discriminating signal sometimes lives ONLY in the top-level `message` with an empty `errors` array. A classifier must scan both (`src/operations/review.ts`). Classification stays best-effort: no stable machine-readable discriminator exists.
- **`octokit.graphql` reads some variable names as request options.** `query`, `method` and `url` throw before any request leaves; `headers`, `request`, `baseUrl`, `mediaType` and `operationName` are taken silently and never reach GitHub. Name variables otherwise (`$search`). A test that stubs `graphql` cannot catch this; the contract suite on the real octokit does.
- **Octokit throttling spaces mutations**: calls on the `triggersNotification` list (review/comment creation) are spaced ~3s by Bottleneck groups. The App's clients share octokit's default groups across the process; `createUserOctokit` keys them per token (`deriveThrottleKey`). A test that sends mutations builds its client unthrottled (`throttle: false`, as `test/client/helpers.ts` does), so no limiter spaces it and fake timers are safe.

## Test fixtures

`test/fixtures/*.json` are sanitized payloads from `@octokit/webhooks-examples`, copied in, never imported at test time. Nothing re-verifies them against live deliveries.
