# API changelog

The `mergebrief` CLI is the supported integration surface; the `/api` routes are not documented for direct use. This page exists because the CLI passes their responses through as the server sent them ([Output contract](./use/cli.md#output-contract)).

Consumer-visible changes to the public HTTP surfaces, `/api/*` including
the browser-managed `/api/auth/*` management routes, keyed to the
**server version** (`GET /api/version`; surfaced by
`mergebrief auth status`). Entries name the version that shipped them,
NOT a git SHA: releases are what adopters deploy, and the version string is
what a skewed client can actually see. (Within this monorepo, pre-release
"versions" are the `SERVER_VERSION` the operator sets; `dev` means an
untagged build; key such entries to the merge date instead.)

The rule: any release can add a field or a route. A removal, a rename or a
change of type is announced on this page first and happens no earlier than the
release after that one. An entry that breaks the rule says so.

## dev (2027-01-02)

The removals below predate the rule above, so this page did not announce them first. The CLI and the web app of 0.7.0 and later need none of them.

- **Removed** `POST /api/repos/:repoId/pulls/:prNumber/review`, the one-step review submit, and its `submit-review` operation. Since 0.7.0 it only answered `409 pr-changed-since-read`; it now answers `404`. `mergebrief submit` of 0.6.5 or earlier exits 4 where it exited 5, and the `mergebrief` skill of 0.6.5 or earlier stops at its opening `capabilities --require` check, because `submit-review` is no longer listed. Update the CLI and the skill, then use `submit --preview` and `submit --confirm <id>`.
- **Removed** `commentsDegraded` from the receipt of `submit --confirm`, which the CLI prints as the server sent it. It was true when `commentsFolded` was above 0, so read `commentsFolded > 0` instead. A script that reads the old field from a newer server finds nothing there, whatever the CLI version. The CLI's README had called the field temporary since 0.1.0.
- **Removed** five fields from `GET /api/instance-settings/models/:provider`: `provider` and `total` from the answer, and `releasedAt`, `retiresAt` and `lifecycle` from each item. Only a signed-in browser can read this route, and no version of the web app reads any of the five, so nobody on an older version sees a difference.

## dev (2026-12-29)

- **Added** `GET /api/repos/:repoId/pulls/:prNumber/planned-groups?head=`, to whoever may read the pull request's brief. While a pull request's first brief is written in more than one model call, it answers `{ groups }`, each `{ id, title, summary }` in reading order, from the moment the PR meta's `parts` appears. A retry may plan other groups. In every other state, a `head` that is not the newest included, it answers `{}`.
- **Added** the `liveRead` query key on `GET /api/inbox`: `wait` or `background`, `wait` when absent, any other value `400 invalid-request`. With `background` the server still checks the reader's access on GitHub, then answers the stored rows and reads their current facts from GitHub in the background.
- **Added** the optional `liveReadDue: true` on the `GET /api/inbox` response. Only a `background` read carries it: at least one row the reader may see, on this page or another, or a listed row's open pull request list, is due a live read. Read again without `background` for the current facts.
- **Added** the optional `liveReadMissed: true` on the `GET /api/inbox` response: the live read left at least one listed row unread, so the rows may be behind GitHub. GitHub refused the read, did not answer in time, or more rows were due than one read takes; the listed rows are read first, so the last case is rare. Before, such a response carried no mark.

## dev (2026-12-28)

- **Added** to the `answer` of an explanation result, for a pull request too large for one model request: `sections` (`title` and `text`, in reading order) and `section` on each item of `outcomes` and `smaller`, the place of its section counted from 1. Such an answer can hold more than four outcomes. `unexplained` lists the titles of the change groups the explanation could not cover. `sections` and `section` are absent from an answer written in one request. `unexplained` can come with any answer, and so can files in `shortened` that are not generated: one too large to read, or one in a part that could not be explained. During a rolling upgrade, older API processes cannot read answers with `sections` or `unexplained`, even when one call produced the answer. Upgrade all API processes and reload any browser tabs opened before the upgrade.
- **Added** `calls` to `explanation estimate`, the model calls an explanation takes when the pull request is too large for one. Each is one run of the daily cap, and all of them are counted before the first is sent, so nothing starts when the cap has no room for them. `inputTokens` is then the total over every call but the last, which joins the replies of the others, so its size is not known yet, and `maxOutputTokens` the limit of each. `calls` is absent for one call.
- **Changed** `inputTokens` of `explanation estimate` for OpenAI, Anthropic and OpenRouter: one token is now counted for every two bytes, where every byte was one, so the same pull request shows about half as many. One call may now hold 400,000 tokens instead of 272,000.

## dev (2026-12-25)

- **Added** `thumbnail=summary` and `thumbnail=inline` on the attachment and committed-file reads of a pull request, beside `thumbnail=strip`: a WebP at most 1600 or 2560 pixels wide. An image that needs no resize (a GIF, a WebP, one of 100 KB or less, or one no wider than the form), and any image while the server is busy resizing others, answers `200` with its original bytes and type. One that cannot be resized, or whose WebP is not smaller, answers `404 not-found`.
- **Added** `{ include, exclude }` as a value of `labels`, `titleKeywords` and `baseBranches` in the block `GET` and `PUT /api/instance-settings/trigger-conditions` carry. Either list may be left out. A plain list still means `include`, and the server answers a value without `exclude` as a plain list.
- **Added** four kinds of `unmetConditions` item for a push an `exclude` list holds: `excluded-labels` (`labels`, the ones the pull request carries), `excluded-title-keywords` (`keywords`, the ones in the title), `excluded-base-branch` (`base`, absent when GitHub named none, and `branches`) and `excluded-paths` (`paths`, the exclude globs, and `include`, empty when none is set). A client that does not know a kind should drop the item and treat the list as partial. Inside an `any` item, a condition's own kind and its `excluded-` kind are one condition: both must clear, and together they are one alternative.

## dev (2026-12-20)

- `explanation show`, `history`, `evidence`, `estimate` and `status` read a selected base and head. Check the returned state before using a result. Historical answers keep their original source versions.
- **Changed** the `answer` of an explanation result. `headline` and `summary` replace `lead`. `summary` is an empty string on every new answer, and only answers saved earlier have text in it. `area` names the part of the product and what it is, `why` gives the stated reason for the change, and an outcome's `how` says how the code does it. Each of the three is absent when the explanation gave none. An outcome's `visual` replaces its `table`: every visual has a `kind` (`comparison`, `cases`, `pictures`, `results`, `steps` or `table`) and a `caption`, and a client should skip a kind it does not know. A `pictures` visual names images of the pull request's description by their Media keys: `after`, and `before` when the description shows one. A passage can carry a short `label`. `omitted` counts the outcomes left out because their code reference could not be verified, and is absent when there are none. Saved answers are converted on upgrade.
- **Added** to the `answer` of an explanation result, each absent when the explanation has none: `type` (`bug-fix`, `feature`, `refactor`, `documentation` or `chore`), `check` (the one thing to confirm first, with the `outcomeId` it is about when that outcome was kept), `terms` (a product term and its meaning), `flow` (how the changed parts connect: one or two paths of steps, each step with an optional `change` and `branch`) and `smaller` (changes worth one line, each with its code passage). `omitted` counts smaller changes too. `shortened` lists the paths of the generated files whose contents the explanation did not read.
- `explanation request` requires `external-write` and the estimate's unexpired `quoteId`. A changed input, account, credential or API process can invalidate it. A matching request joins an attempt that is still waiting or running. After one that ended `failed` or `uncertain` it starts a new attempt, which counts as another run. Use the returned ID for status.
- **Added** the `409 explanation-estimate-expired` error code to `explanation request`, for a `quoteId` that ran out of time, was made before a restart or by another API process, or no longer matches the account, the settings or the comparison. It answered `409 pr-changed-since-read` before. Ask for a new estimate.
- A change saved for later can name an outcome of the explanation with `saved set --outcome <resultId>:<outcomeId>`. The server verifies the selection and binds it to its original evidence.
- Operators can read and save the policy for high-level explanations through browser-only `GET` and `PUT /api/instance-settings/explanation-policy`. The value is `{ mode, allRepositories, repositories, route? }`: `mode` is `off`, `on-demand` or `automatic`, `repositories` lists GitHub repository ids, and an absent `route` follows the Brief generator. An absent policy is off. Saves use the Instance settings revision and passphrase guard.
- In `automatic` mode a new Brief opens once its explanation is written, or after 90 seconds. Until then the pull request reads as still generating: `headBriefStored` is false, `revisions` leaves the Brief out, and `generation.phase` is `explaining`, a new value. `GET /api/repos/:repoId/pulls/:prNumber` carries `explainsEveryBrief: true` in that mode and leaves it out otherwise.
- In `automatic` mode the worker requests an explanation of each new Brief. `explanation status` and the pull request's explanation state show that attempt like any other, and `explanation request` joins it while it is in progress. No request field asks for an automatic attempt, and a body that names an origin is refused with 400. An attempt stopped at the daily cap ends with the reason `budget`. One stopped by a settings save while it waited ends with `settings-changed`, or with `disabled` when that save turned explanations off. While that request may still be on its way, `explanation show --json` carries `awaitsAutomatic: true`; it is absent otherwise, and a client can read again every few seconds until it goes.
- `explanation show --json` carries `offForInstance: true` while explanations are off for the whole instance, and leaves it out when only this repository goes without.
- `explanation estimate` no longer answers `reservedMicros`: each explanation counts as one or two runs toward the daily cap, and MergeBrief keeps no price for it.
- `shared-span` returns the base, head and index of the latest stored Brief. It omits personal comparisons. `groups` also accepts an explicit base and head.
- `saved list`, `saved set` and `saved clear` work on the changes a reviewer saved for later. Each command names an explicit Brief, and updating or clearing an item requires its current version. A conflict returns 409 and leaves the item intact. `--note` stores a private note, `wording` in the response. An update that leaves it out removes the note and keeps the item.
- `submit --preview` shows the exact review and returns a short-lived ID. Counts are opt-in with `--include-receipt`. Publish with `submit --confirm <id>`. The legacy single-step request returns 409 so older clients cannot bypass confirmation.
- **Added** the `409 review-not-delivered`, `409 review-already-delivered` and `502 review-delivery-unconfirmed` error codes to `submit`. Confirming the same preview again checks with GitHub whether it was submitted and never submits it twice. A confirm with `checkOnly: true` only checks: a review that was never sent answers `409 review-not-delivered`. A review still open on GitHub answers `409 pending-review-held`. One the reviewer submitted there, without the body sent here, answers `201` with `finishedOnGitHub: true`: the counts cover what GitHub holds, and the other comments are drafts again.
- **Added** the `409 review-preview-expired` error code to `submit --confirm`, for a preview that ran out of time, was replaced, or is older than the reviewer's last change. It answered `409 pr-changed-since-read` before.
- `reviews <number>` returns confirmed reviews on the selected revision. With `--attempt <id>` it reads the signed-in reviewer's own delivery status without sending anything.

## dev (2026-12-11)

- **Changed** the English lines of `operator-only` to `only an operator of this instance can do this` and of `human-only` to `only a signed-in reviewer can do this`: a settings save answers both, as well as a read and a clear.
- **Changed** `PUT` and `DELETE /api/instance-settings/connections/:type` take `github`, the URL fallback token. A save takes `{ secret }`, sealed for `https://api.github.com`; an `email` or `site` answers `400 invalid-request`. It follows the same refusal order, sign-in age and host passphrase as every Connection save. The worker checks it by asking GitHub whose token it is, and the token serves only that account. `GET /api/instance-settings/connections` lists a `github` row like any other, except that an `active` token whose owner no check has read yet answers `pending`: it serves nobody until one has. The owner is never on the wire.
- **Changed** the URL fallback token now lives in the database, as the `github` Connection. The worker reads `MERGEBRIEF_URL_FALLBACK_TOKEN` once, on its first start with it set, and never again. `GET /api/instance-config` answers `url-fallback-token` with `livesIn: "database"` once that happened or a `github` Connection exists: `{ type: "withheld" }` while a live Connection holds it, and `leftoverVariable` while the api's environment still sets the variable.
- **Changed** `PUT /api/instance-settings/pull-request-retention` and `PUT /api/instance-settings/audit-retention` take at most 36,500 days; a longer window answers `400 retention-days-invalid`. A stored window over 36,500 days reads as keep forever, and a config file whose `retention.pullRequestDays` or `retention.auditDays` is over it refuses boot.

## dev (2026-12-10)

- **Added** `GET`, `POST /api/instance-settings/trackers` and `PUT`, `DELETE /api/instance-settings/trackers/:entryId`, for Operators on a browser session (anyone else gets `403 operator-only`, an API token `403 human-only`), with the same sign-in age and `409 setting-changed-since-read` rules as the daily cap.
  - `GET` answers `{ revision, entries, siblingRepos }`: each entry `{ id, tracker }`, `tracker` the config file's entry shape without `siblingRepos`, and `siblingRepos` true only while the file sets it and a GitHub entry is stored.
  - `POST` and `PUT` take `{ tracker, readRevision }` and answer `201` and `200 { revision, entry }`; a changed entry comes back under a new id. Refusals, in this order and all before the sign-in age and the passphrase: a body of the wrong shape `400 invalid-request`; an entry the config file's schema refuses `400 tracker-invalid`; `PUT` on no stored entry `404 not-found`; a Notion or Jira entry while no Connection of its type is active `409 tracker-not-connected`; a list holding two GitHub or two Jira entries, more than 8, or one prefix twice `409 tracker-conflict`. An add or a change needs the host passphrase when one is set.
  - `DELETE` takes `?readRevision=` (`400 invalid-request` without it), never needs the passphrase, and answers `200 { revision }`, or `404 not-found` for no stored entry.
- **Changed** the instance's trackers now live in the database. The server copies the config file's `trackers` list on its first start and no longer reads it after that; `trackers[].siblingRepos` stays the file's. `GET /api/instance-config` answers `trackers` with `livesIn: "database"` and its `leftover` line (`trackers.notion`, `trackers.jira`, `trackers.github`, or `trackers.github.issuesRepo` where the GitHub entry still sets `siblingRepos`) while the file still sets one.
- **Added** the `400 tracker-invalid`, `409 tracker-not-connected` and `409 tracker-conflict` error codes.
- **Added** `PUT /api/instance-settings/attachments`, for Operators on a browser session (anyone else gets `403 operator-only`, an API token `403 human-only`), with the same sign-in age and `409 setting-changed-since-read` rules as the daily cap. It takes `{ value: { quotaFiles, quotaMb, quotaWindowMinutes, mediaMaxMb }, readRevision }`: all four limits, each a whole number of at least 1 and `quotaMb` at least 10, or it answers `400 attachment-limits-invalid` before the sign-in age; a body of the wrong shape answers `400 invalid-request`. It never needs the host passphrase. It answers `200 { revision, value }`, and the next upload or media read is held to the new limits.
- **Added** `PUT /api/instance-settings/pull-request-retention` and `PUT /api/instance-settings/audit-retention`, with the same rules. Each takes `{ value, readRevision }`: whole days, at least 1 for pull requests and at least 30 for audit history, or `null` to keep rows forever, else `400 retention-days-invalid` before the sign-in age; a body of the wrong shape answers `400 invalid-request`. A shorter window, or a first window after forever, needs the host passphrase when one is set (`403 settings-passphrase-required`, `403 settings-passphrase-wrong`, `429 settings-passphrase-locked`); a longer one, forever, or the window already in effect does not. A stored window that no longer parses counts as forever. The save deletes nothing: the next nightly purge does. It answers `200 { revision, value }`.
- **Added** `PUT /api/instance-settings/update-check`, with the same rules. It takes `{ value, readRevision }`, `value` `true` or `false`, else `400 invalid-request`, and never needs the host passphrase. It answers `200 { revision, value }`; the api reads the switch before each release fetch, so a save needs no restart.
- **Changed** the attachment limits, both retention windows and the update check switch now live in the database. The server copies the config file's `attachments` block, `retention` block and `updateCheck.enabled` on its first start and no longer reads them after that; `updateCheck.url` and `audit.privateWrites` stay in the file. `GET /api/instance-config` answers `attachment-files`, `attachment-megabytes`, `attachment-window`, `media-max-megabytes`, `pull-request-retention`, `audit-retention` and `update-check` with `livesIn: "database"`, each with its `leftover` line while the file still sets it. A retention window answers no `value` while it keeps rows forever.
- **Added** the `400 attachment-limits-invalid` and `400 retention-days-invalid` error codes.
- **Changed** `PUT` and `DELETE /api/instance-settings/connections/:type` take `notion` and `jira` too. A Notion save takes `{ secret }`, the integration token, sent only to `https://api.notion.com`. A Jira save takes `{ secret, email, site }`: the API token, the email of the account that owns it, and the site as the one name before `.atlassian.net` (`acme` for `acme.atlassian.net`). The email and token are sealed together for that site's host, so a changed site is a new save with the token pasted again. Refusals, in this order and all before the sign-in age and the passphrase: a body whose fields do not fit the type (an `email` or `site` on any other type, or a Jira save missing either) `400 invalid-request`; the secret `400 connection-secret-invalid`; a site that is not one DNS label (a dot, a scheme, a port, a path or a user part) `400 connection-site-invalid`; an email with no single `@` between two parts or with a space `400 connection-email-invalid`. The worker checks a Notion token by reading the integration's own user, and a Jira account by the site's cloud id and the account's scope.
- **Added** `site` on a `jira` row of `GET /api/instance-settings/connections`: the label the account is sealed for. No row answers the email or the token.
- **Added** `PUT /api/instance-settings/connections/jira/link-hosts`, for Operators on a browser session (anyone else gets `403 operator-only`, an API token `403 human-only`), with the same sign-in age and `409 setting-changed-since-read` rules as the daily cap. It takes `{ hosts, readRevision }`: up to 4 bare host names, none on `atlassian.net`, none twice in any case, or it answers `400 jira-link-hosts-invalid` before the sign-in age; a body of the wrong shape answers `400 invalid-request`. It never needs the host passphrase or the Jira token. It answers `200 { revision, hosts }` with the list as stored, lowercased.
- **Changed** the Notion token and the Jira account now live in the database, as Connections, and the Jira link hosts as an Instance setting. The worker reads `NOTION_TOKEN`, `JIRA_EMAIL` and `JIRA_API_TOKEN` (or the names `tokenEnv` and `emailEnv` give) once, on its first start, for each `contextSources` entry the file lists, and never again. `GET /api/instance-config` answers `notion-token`, `jira-token`, `jira-email` and `jira-site` with `livesIn: "database"` once that happened or a Connection of that type exists: the token and the email `{ type: "withheld" }` while a Connection holds them, the site the live Connection's own, and `leftover` the file's whole entry (`contextSources.notion`, `contextSources.jira`) while the file still lists it. `jira-link-hosts` always answers from the database, copied from the file's Jira entry on the server's first start.
- **Added** the `400 connection-site-invalid`, `400 connection-email-invalid` and `400 jira-link-hosts-invalid` error codes.
- **Added** `PUT /api/instance-settings/link-fetch`, for Operators on a browser session (anyone else gets `403 operator-only`, an API token `403 human-only`), with the same sign-in age and `409 setting-changed-since-read` rules as the daily cap. It takes `{ value: { mode, hosts?, maxTotalChars? }, readRevision }`: the whole form, checked by the config file's own `linkFetch` schema, so `hosts` goes with `allowlist` only and `allowlist` needs one, each an exact lowercase host name. `maxTotalChars` left out is 40,000. A form the schema refuses, or more than 100 hosts, answers `400 link-fetch-invalid` and a body of the wrong shape `400 invalid-request`, both before the sign-in age and the passphrase, so neither counts a try. A move to `public`, from `off` to `allowlist`, or a host the list did not hold needs the host passphrase when one is set (`403 settings-passphrase-required`, `403 settings-passphrase-wrong`, `429 settings-passphrase-locked`). It answers `200 { revision, value }` with the form as stored, each host once.
- **Changed** link fetching now lives in the database. The server copies the config file's `linkFetch` block on its first start and no longer reads it after that. `GET /api/instance-config` answers `link-fetch-mode`, `link-fetch-hosts` and `link-fetch-max-chars` with `livesIn: "database"`, each with its `leftover` line (`linkFetch.mode`, `linkFetch.hosts`, `linkFetch.maxTotalChars`) while the file still sets it. A stored value that does not parse answers the mode as `off`, the mode the worker then runs.
- **Added** the `400 link-fetch-invalid` error code.
- **Added** `GET /api/instance-settings/trigger-conditions/pulls` and `GET /api/instance-settings/trigger-conditions/try`, for Operators on a browser session (anyone else gets `403 operator-only`, an API token `403 human-only`). Neither stores anything.
  - `/pulls` answers `{ pulls }`: at most five open pull requests a push asked a Brief of, most recent push first, each `{ repoId, prNumber, repoSlug, title, pushedAt }`. `repoId` is a decimal string, `repoSlug` and `title` may be null, `pushedAt` is ISO 8601.
  - `/try?repoId=&prNumber=&draft=` judges an unsaved block, sent as JSON in `draft` (at most 8,192 characters), on the pull request as GitHub reports it at that call. It answers `{ headSha, outcome, conditions }`: `outcome` is `met` or `held`, and each condition is `{ kind, inAny, met, unmet }`. A block the instance's check refuses answers `400 trigger-conditions-invalid`; a missing key or a `draft` that is not JSON answers `400 invalid-request`; a pull request the instance holds no open row for answers `404 not-found`; GitHub's refusal or outage answers as the other GitHub reads do.
- **Added** `PUT /api/instance-settings/generator`, for Operators on a browser session (anyone else gets `403 operator-only`, an API token `403 human-only`), with the same sign-in age and `409 setting-changed-since-read` rules as the daily cap. It takes `{ value: { provider, model?, effort? }, readRevision }` and answers `200 { revision, value }`; an absent `model` or `effort` is the provider's default. A changed provider or model needs the host passphrase when one is set; a change of effort alone, or the value already in effect, does not. Refusals, in this order: a body or value of the wrong shape, an unknown provider or effort, `400 invalid-request`; a CLI provider (`claude-code`, `codex`, `cursor`) on the shipped image, `409 cli-providers-unavailable`; a model the provider does not take, such as none for `openai` or `openrouter`, `400 generator-model-invalid`; an API provider with no key in use (no `active` or `failing` Connection), `409 provider-not-connected`; a model that is not on the provider's stored list, `409 model-not-listed`. A provider with no stored list takes any model id.
- **Added** `PUT /api/instance-settings/full-regeneration`, `/detail-concurrency`, `/huge-span-ratio`, `/revision-narrative`, `/force-multi-call`, `/hard-timeout`, `/inactivity-timeout` and `/kill-grace`, for Operators on a browser session, with the same rules. Each takes `{ value, readRevision }` and answers `200 { revision, value }`; `null` saves the key as not set, so its default applies. None needs the host passphrase. `full-regeneration` takes `never`, `on-model-swap` or `always`, and the two switches `true` or `false`, else `400 invalid-request`; `detail-concurrency` takes a whole number of at least 1, else `400 detail-concurrency-invalid`; `huge-span-ratio` a number above 0 and at most 1, else `400 huge-span-ratio-invalid`; the three timers whole milliseconds above 0 and at most 2,147,483,647, else `400 generator-timeout-invalid`. On the shipped image a timer answers `409 cli-providers-unavailable`, whatever its value.
- **Added** `generatorProviders` to `GET /api/instance-config`: the providers this instance can generate with, API providers first, without the CLI providers on the shipped image. The read now lists `hard-timeout`, `inactivity-timeout` and `kill-grace` wherever a CLI provider can run, whichever provider is stored, and never on the shipped image.
- **Changed** the English line of `provider-not-connected` to `this provider has no key in use`: a generator save answers it as well as a model refresh.
- **Added** `GET /api/instance-settings/trigger-conditions` and `PUT /api/instance-settings/trigger-conditions`, for Operators on a browser session (anyone else gets `403 operator-only`, an API token `403 human-only`). `GET` answers `{ revision, value, unreadable }`: the instance's trigger conditions in the config file's shape (a map of conditions, or `"off"`), or `null` when none are stored. `unreadable` is `true`, with `value` `null`, when the stored block no longer passes the instance's check: the worker then holds every push until a save replaces it. `PUT` takes `{ value, readRevision }` with the same rules as the daily cap's save: a sign-in from the last 15 minutes, `409 setting-changed-since-read`, and never the host passphrase. It answers `200 { revision, value, unreadable: false }` with the block as stored, a save over an unreadable block included. A block the instance's check refuses, `paths` included, answers `400 trigger-conditions-invalid` and stores nothing; a body of the wrong shape answers `400 invalid-request`.
- **Changed** the instance's trigger conditions now live in the database. The server copies the config file's `triggerConditions` block on its first start and no longer reads it after that. `GET /api/instance-config` answers `trigger-conditions` with `livesIn: "database"`, and with `leftover: "triggerConditions"` while the file still sets the block.
- **Changed** the model provider's key now lives in the database, as the provider's Connection. The worker reads it from its environment variable once, on its first start with that provider, and never again. `GET /api/instance-config` answers `anthropic-key`, `openai-key` and `openrouter-key` with `livesIn: "database"` once that happened or a Connection of that type exists: `value` is `{ type: "withheld" }` while a Connection holds a key in use and absent while none does, and `leftover` is `generator.apiKeyEnv` while the config file still sets that line for the provider. Until then the key answers as before, naming its variable.
- **Added** `leftoverVariable` on a key of `GET /api/instance-config`: the name of an environment variable that is still set though a Connection holds that key, so the variable is no longer read. Only the three provider keys answer it, and only while the api's own environment sets the variable.
- **Added** `GET /api/instance-settings/connections`, for Operators on a browser session (anyone else gets `403 operator-only`, an API token `403 human-only`). It answers `{ connections }`, one entry per saved secret: `{ id, type, host, state, lastFour, setAt, setBy?, lastCheckAt?, lastCheckError?, retiredAt? }`. `type` is `anthropic`, `openai` or `openrouter`; `state` is `pending`, `active`, `failing`, `retired` or `rejected`; `lastFour` is empty for a secret shorter than 16 characters; `setBy` is a GitHub user id as a decimal string; dates are ISO 8601. No route answers a secret.
- **Added** `PUT /api/instance-settings/connections/:type` and `DELETE /api/instance-settings/connections/:type`, for Operators on a browser session (anyone else gets `403 operator-only`, an API token `403 human-only`). Both need a GitHub sign-in from the last 15 minutes and, on an instance that sets a host passphrase, the passphrase header: every write of a Connection is a loosening change. `:type` is `anthropic`, `openai` or `openrouter`; any other answers `404`.
  - `PUT` takes `{ secret }`: 16 to 512 characters after trimming, with no white space or control character inside, or it answers `400 connection-secret-invalid`. It answers `202` with the saved row as the read shapes one, `state: "pending"`. The newest save wins, with no revision to send. The worker then checks the key with the provider: on a pass the row turns `active` and the key it replaces turns `retired`, kept 24 hours then deleted; on a refusal the row turns `rejected`, its secret is deleted and `lastCheckError` holds the provider's words, and the older key stays in use. An instance whose api has no settings key answers `500 settings-key-unavailable`.
  - `DELETE` retires the type's key in use, deletes its pending and rejected rows, and answers `200 { connections }` with what is left; `404` when the type holds nothing.
  - Each write's audit row holds the type and `connected`, `replaced` or `removed`, never any part of the secret.
- **Added** the worker log events `connection.check` (a saved key's check: `outcome`, `connectionType`, `connectionId`) and, on the api, `connection.seal.fail`.
- **Added** `GET /api/instance-settings/models/:provider`, for Operators on a browser session (anyone else gets `403 operator-only`, an API token `403 human-only`). It answers one page of the models the instance stored from the provider's own list at the last check of its key: `{ provider, refreshedAt, hasList, total, items, nextOffset }`. `:provider` is `anthropic`, `openai` or `openrouter`; any other answers `404`. An item is `{ id, isLead, displayName?, releasedAt?, retiresAt?, lifecycle? }`; dates are ISO 8601 and `lifecycle` is `active`, `deprecated` or `retired`. `refreshedAt` is null and `hasList` false while nothing is stored, and `nextOffset` is null on the last page.
  - It takes `q` (the typed text, at most 100 characters after trimming), `offset` (a whole number, default 0) and `limit` (1 to 50, default 10); a value outside those answers `400 invalid-request`.
  - With no `q` the items are the lead group (`isLead: true`), then the rest, each in the provider's order. With `q` they are the matches, best first, and every `isLead` is false: the exact id, an id that starts with the text, a word that starts with it, the text anywhere, then matches that take a typo. Case and separators are ignored and words match in any order.
  - Anthropic and OpenRouter store only models that say they support structured output; OpenAI's list is stored whole.
- **Added** `POST /api/instance-settings/models/:provider/refresh`, for Operators on a browser session (anyone else gets `403 operator-only`, an API token `403 human-only`). It takes no body, queues the worker's check of the provider's key in use, which reads the provider's list again, and answers `202` with no body. It changes no setting, so it needs no recent sign-in and no host passphrase. A provider with no key in use answers `409 provider-not-connected`. A key checked under a minute ago, or one whose earlier refresh is still under way, answers `429 model-refresh-too-soon` with `Retry-After` in seconds.
- **Added** `PUT /api/instance-settings/daily-cap` and `PUT /api/instance-settings/draft-debounce`, for Operators on a browser session (anyone else gets `403 operator-only`, an API token `403 human-only`), with the same sign-in age and `409 setting-changed-since-read` rules as the `allowed` lists. Each takes `{ value, readRevision }` and answers `200 { revision, value }`.
  - The daily cap's `value` is a positive whole number or `"unlimited"`; anything else answers `400 daily-cap-invalid`. Raising it or setting `"unlimited"` needs the host passphrase when one is set; lowering it, or saving the value already in effect, does not.
  - The draft wait's `value` is a positive number of seconds, or `null` for no wait; anything else answers `400 draft-debounce-invalid`. It never needs the passphrase.
  - A body of the wrong shape answers `400 invalid-request`. A change to the other setting since `readRevision` is not a conflict.
- **Added** `revision` to `GET /api/instance-config`: the Instance settings revision the daily cap and the draft wait were read at, as a decimal string. Send it as `readRevision` on a save of either value. A save answers a new revision: send it as `readRevision` on the next save of the same value only. For the other value, send the revision you read it at, or read `GET /api/instance-config` again: the stale check compares each value's own last change with `readRevision`, so a newer revision from the first save would let a change another Operator made to the other value in between pass unseen.
- **Changed** the daily cap and the draft wait now live in the database. The server copies `spend.maxGenerationsPerDay` and `drafts.debounceSeconds` from the config file on its first start and no longer reads the file's lines. `GET /api/instance-config` answers `daily-cap` and `draft-debounce` with `livesIn: "database"`, and with `leftover` while the file still sets the line. `GET /api/spend` and the pull request read's `draftPolicy` answer the saved value with no restart.
- **Changed** the generator's provider, model, effort, tuning keys and timeouts now live in the database. The server copies them from the config file's `generator` block on its first start and no longer reads the file's lines. `GET /api/instance-config` answers `provider`, `model`, `effort`, `full-regeneration`, `force-multi-call`, `detail-concurrency`, `revision-narrative`, `huge-span-ratio`, `hard-timeout`, `inactivity-timeout` and `kill-grace` with `livesIn: "database"`, and each but `provider` and `model` with `leftover` while the file still sets the line. Which provider's keys it answers follows the stored provider. `base-url`, `command`, `provider-routing`, `referer`, `title` and the provider's key variable still come from the file, and only while the file's block names the stored provider. The routes below save the stored values.
- **Added** the host passphrase for loosening Instance settings saves, on when the API's environment sets `SETTINGS_PASSPHRASE`. Today the loosening saves are `POST /api/instance-settings/allowed/users` and `POST .../accounts`, and a `PUT /api/instance-settings/daily-cap` that raises the cap or sets `"unlimited"`; a removal never needs it. The request carries it in the `MergeBrief-Settings-Passphrase` header, as base64url without padding of its UTF-8, never in the address or the body. The server checks the browser session, the Operator and the sign-in age first, and reads the header only after they pass.
  - `403 settings-passphrase-required`: the save needs the passphrase and the header is missing, empty, longer than 1024 characters or not base64url of UTF-8. It does not count as a try.
  - `403 settings-passphrase-wrong`: the passphrase is wrong. It counts as a try.
  - `429 settings-passphrase-locked`: five wrong tries within 15 minutes of the first wrong one lock every save that needs the passphrase, instance-wide, for 15 minutes. The response carries `Retry-After` in seconds. Removals and the lookups stay open.
- **Added** `environment` to `livesIn` on `GET /api/instance-config`: the server's environment alone sets the key, and no page can change it. Today only `settings-passphrase` answers it. Treat a location you do not know as unlabelled.
- **Added** the `settings-passphrase` key to `GET /api/instance-config`: `{ type: "scalar", scalar: true }` when the host passphrase is set and `false` when it is not, with `livesIn: "environment"`. The value itself is never sent.
- **Added** `signedInAt` on `GET /api/auth/session`: when this browser session signed in with GitHub, ISO 8601.
- **Added** `viewer.id` on `GET /api/auth/session` and the Inbox: the viewer's GitHub user id, a decimal string.
- **Added** `window=separate` on `GET /api/auth/github`: the callback lands on `/sign-in/end?outcome=<outcome>` instead of an app page, for every outcome. The mark lives ten minutes, like the state, and a sign-in started later without the parameter replaces it. `outcome` is `signed-in`, `cancelled`, or the failure code the same-tab sign-in carries home in `error` (`sign-in-failed`, `github-unavailable`, `account-not-allowed`); treat a value you do not know as a sign-in that did not finish.
- **Changed** a GitHub sign-in from a browser that already holds a session for the same person ends that older session (was: it stayed live until it expired). An older session that belongs to someone else is not ended: its cookie is replaced, as before, and the session stays until it expires.
- **Added** the `allowed` lists under `/api/instance-settings/allowed`, for Operators on a browser session (anyone else gets `403 operator-only`, an API token `403 human-only`). Ids and revisions are decimal strings.
  - `GET /api/instance-settings/allowed` answers `{ revision, users, accounts }`; an entry is `{ id, githubId, login? }`, and `login` is absent on an entry that was copied from the config file.
  - `GET .../users/lookup?login=<login>` answers the person GitHub names for that exact login, `{ githubId, login, name?, avatarUrl }`, and `404` for nobody, an organization or a bot. `GET .../accounts/candidates` answers `{ accounts }`, the accounts the GitHub App is installed on, each `{ githubId, login, avatarUrl? }`.
  - `POST .../users` takes `{ login, githubId, readRevision }` and `POST .../accounts` takes `{ githubId, readRevision }`; both answer `201` with `{ revision, entry }`. The server asks GitHub again and answers `404` when the login no longer names that id, or the App is not installed on that account. `DELETE .../users/:entryId?readRevision=<revision>` and the same under `accounts` answer `200` with `{ revision }`.
  - A save needs a GitHub sign-in from the last 15 minutes (`403 sign-in-too-old`). `409 setting-changed-since-read` means the list changed after `readRevision`: read it again. `409 setting-entry-exists` means the list already holds that id, and `409 setting-list-full` that it holds 1000 entries.
- **Added** `GET /api/instance-config`: every key of the instance config with `livesIn` (`file`, `default` or `database`) and, where the server knows one, the value in effect. A key that lives in the database carries `leftover`, the config file's dotted key, while the file still sets a line the server no longer reads. A value is `{ type: "scalar", scalar }`, `{ type: "list", items }`, `{ type: "variable", variable }` for a credential (the name of the environment variable that holds it, never its value) or `{ type: "withheld" }` for text the server will not send. A URL comes back as its origin and path only. Operators only, on a browser session: anyone else gets `403 operator-only`, and an API token gets `403 human-only`. `key`, `livesIn` and `type` are open vocabularies: treat a value you do not know as unknown, not as an error.

## dev (2026-11-21)

- **Added** `POST /api/repos/:repoId/pulls/:prNumber/generate-every-push/on` and `/off`: a per-PR switch that skips trigger conditions for every push of the pull request while it is on. Both answer `204` with no body, from a signed-in browser only (an API token gets `403 human-only`), for a viewer who can push to a repository in an installation (`404` otherwise). Turning it on confirms push access with GitHub at the call and, on an open pull request whose current head is `held`, releases that head as `POST .../regenerate` would; turning it off writes no generation row: a head released while it was on keeps skipping the conditions, and any other head, queued or pushed later, is checked when it runs. `GET /api/repos/:repoId/pulls/:prNumber` and each `GET /api/inbox` item carry `generateEveryPush` (`false` on a url row).
- **Added** `generation` on `GET /api/inbox`: `held` lists only the rows whose newest head trigger conditions hold, together with the other filters; any other value is a 400. The response carries `heldTotal`, the held rows of the requested view under every filter but this one, so a client can count the held view from any view, and each item carries `viewerCanPush`, the viewer's push permission on an installation row's repository as GitHub's repository listing answered it (`false` on a url row), the bar `POST /api/repos/:repoId/pulls/:prNumber/regenerate` holds a held head's Generate to.
- **Added** `held` to `generation.status` on `GET /api/repos/:repoId/pulls/:prNumber`
  and `GET /api/inbox`: a trigger condition keeps the head from generating.
  It is not terminal: the head generates by itself once every condition
  passes, or at once on `POST .../regenerate`, which now also takes a held
  head. While `held`, the summary carries `unmetConditions`, one item per
  unmet condition (`{ kind, setBy, ... }`, `setBy` is `repo` or
  `instance`). An unmet `any:` group is one `{ kind: "any", conditions }`
  item with no `setBy` of its own; each member carries its own. `kind` is an
  open vocabulary: drop an item of a kind you do not know.
  When the server itself cannot read a stored item, it drops it and sends
  `unmetConditionsPartial: true`: `unmetConditions` is then not the whole
  reason, and is absent when no item was readable.
- **BREAKING**: the `409` code `generation-held` is now `generation-running`,
  on `POST /api/repos/:repoId/pulls/:prNumber/regenerate`, while a run has
  the head claimed. The old code is gone, so a client matching on
  `generation-held` must match `generation-running`. "Held" now names a head
  that trigger conditions keep from generating; the meaning of the 409 is
  unchanged. MergeBrief is pre-1.0, so the rename ships in one step instead
  of expand/contract, and the release that ships it is a breaking release.
- **BREAKING**: `draftPolicy.generate` is gone from
  `GET /api/repos/:repoId/pulls/:prNumber`, so a client that reads it must
  stop. Drafts always queue now; a draft that waits for review is a `held`
  head whose `unmetConditions` carry a `ready-for-review` item.
  `draftPolicy` keeps `debounceSeconds`. MergeBrief is pre-1.0, so the
  removal ships in one step instead of expand/contract, and the release that
  ships it is a breaking release.

## dev (2026-11-18)

- **Added** `q` on `GET /api/inbox`: search text that narrows the list
  together with the other filters. Every word must match, in any order: a
  word matches a title that contains it, whatever its case, and a word of
  digits (with or without a leading `#`) also matches a pull request number
  that starts with it. The value is trimmed and cut to 100 characters, never
  refused. The response carries `searchMatchTotal`, the viewer's rows the
  search text matches whatever the filters or the view, beside `total`, and
  `archivedSearchMatchTotal`, the rows of that count the viewer archived.
  Both are 0 without search text.
- **Added** `sort=created` on `GET /api/inbox`: the list ordered by GitHub's
  creation time of each pull request. Each item carries `githubCreatedAt`,
  null until a webhook or a live read names the pull request after this
  version; a row with no creation time sorts last.
- **Added** `direction` on `GET /api/inbox`: `desc`, the default, lists the
  newest first under any sort, and `asc` the oldest first. A row with no
  value for the sort stays last either way, and the folded layout still
  leads with the rows that need the reviewer. Any other value is a 400.

## dev (2026-11-14)

No server change; the CLI reads the same route.

- **Added** `mergebrief product-diff <n>`: the `productDiff` of `read-brief`
  alone, as `{"productDiff":{…}}`, and `{}` when the brief has none. It takes
  `--revision <headIndex>` like `groups`.

## dev (2026-11-13)

- **Added** `jira` to `intentCheck.primaryTicket.tracker` on `read-brief`: the
  primary ticket is a key of a Jira project the repository lists. Clients that
  treat the tracker set as closed must accept the new value.
- **Changed** which reference becomes `intentCheck.primaryTicket` on
  `read-brief`: a ticket the title names outranks one the branch names, which
  outranks one the description names, closing keyword or not. The keyword now
  only puts its reference first among the description's own. A ticket named in
  several places reports the first of them in `foundIn`. Briefs already stored
  keep their ticket until regenerated.

## dev (2026-11-04)

No server change; the CLI reads the same routes.

- **Changed** `mergebrief session` and `context` with no span flags: exit 0 on
  the latest revision with a finished brief, instead of exit 2. A lone `--base`
  or `--head` stays exit 2.
- **Changed** `mergebrief groups` and `diff` when the head has no brief but an
  older one exists: exit 0 on that older one, naming it on stderr, instead of
  exit 4. No finished brief at all stays exit 4.
- **Changed** session writes with no span flags: exit 0 on the revision you are
  on, instead of exit 2. A lone `--base` or `--head` stays exit 2.
- **Changed** `mergebrief submit` with no span flags: exit 0 on the revision you
  are on when it is the newest code, otherwise exit 5, instead of exit 2.
- **Added** `--revision <headIndex>` on `session`, `context`, `groups`, `diff` and
  every session write.

## dev (2026-11-01)

- **Added** `deltaUnchanged: true` on an available `comparisons.lastReview`
  of `read-pull`: the pull request's own change did not move since the
  checkpoint (a rebase, a base merge or a rewrite only), so no delta is owed.
  `deltaAvailable` is `false` on such a view; the field is absent otherwise.
  `read-delta` answers such a span 404, as it does a skipped one.
- **Added** `unchanged: true` on an available `comparisons.previousBrief` of
  `read-pull`: the same, since the previous brief. `read-narrative` serves
  the span's no-change record (`artifactKind: "revisionNarrativeUnchanged"`,
  no `overview` or `chunks`) in place of a narrative.
- **Added** an unavailable arm to `comparisons.previousBrief` on
  `read-pull`: `{baselineSha, baselineIndex, unavailable}` where a previous
  brief exists but its span has no marks, with the `lastReview` reasons
  (`pending`, `baseline-unavailable`, `span-too-large`). Such a revision
  previously carried no `previousBrief`. Clients that read
  `narrativeAvailable` must branch on `unavailable` first.

## dev (2026-10-27)

- **Added** two optional fields to each card's counts on `read-brief-layout`:
  `rowRuns`, the card's rows as runs of one kind (`<kind><length>`, kinds
  `h` hunk header, `c` context, `a` added, `r` removed, `n` note, `e` an
  expand control's own row), and `splitLineWidths`, the split view's rows
  bucketed by their wider side, absent where it equals `lineWidths`. A
  layout stored before them is removed, so the brief reads as one with no
  layout until a run over it stores a new one; clients that read the counts
  alone are unaffected.
- **Added** optional `packageSourceFiles` on the `read-delta` body
  (`GET /api/repos/:repoId/pulls/:prNumber/delta`): head paths of the span's
  files that `changes-package-source` fires on but no delta chunk carries (a
  rename, a mode change or a binary file). Absent when there are none.
- **Added** `read-brief-layout`
  (`GET /api/repos/:repoId/pulls/:prNumber/brief-layout?base=&head=`): the
  per-chunk row counts stored beside the brief for the span, as
  `{"layout":{"chunks":{...},"files":{...}}}` keyed by chunk id and by
  unattributed file path. A brief stored without them answers
  `{"layout":null}`; a span no brief covers answers 404.
- **Added** `deltaSkipped: true` on an available `comparisons.lastReview`
  of `read-pull`: the worker stored a skip record for the span (too large
  for one delta call, or the call was cut at its output cap), so no delta
  will come. `deltaAvailable` is `false` on such a view; the field is absent
  otherwise. Clients keyed on `deltaAvailable` alone are unaffected.
  `read-delta` answers such a span 404, as it does a span with no delta.
- **Added** `span-too-large` to `comparisons.lastReview.unavailable` on
  `read-pull`: GitHub would not render the span, so it has no marks, and the
  worker stored a skip record for it. Clients that treat the reason set as
  closed must accept the new value.
- **Added** `504 diff-fetch-timeout` to `read-diff`
  (`GET /api/repos/:repoId/pulls/:prNumber/diff`): GitHub did not render the
  span's diff within the read's 25 s deadline; a later retry may succeed.
  `read-diff` now retries GitHub's 422 and 5xx inside that deadline, and
  keeps a diff of up to 64 MB per viewer for 10 minutes. No response shape
  changes.
- **Added** `{ needed, left, cap }` as a second shape of
  `generation.errorParams` on `read-pull`, `list-inbox` and
  `read-generation-claims`: a `capped` row whose large pull request needed
  more runs than the day had left carries the runs it needed, the runs left
  and the daily cap it ran against. Every other `capped` row keeps
  `errorParams` null. Clients that read `errorParams.detail` alone are
  unaffected.
- **Added** `output-cut` to `generation.errorCode`: the model's output
  reached its token cap before it finished. A rerun is cut the same way, so
  `regenerate-brief` refuses it as `409 generation-not-regenerable`. Clients
  that treat the code set as closed must accept the new value.
- **Added** `provider-spend-limit` to `generation.errorCode`: the model
  provider refused the request because its account reached a spend limit,
  either one the operator set or the account tier's monthly cap. The run
  fails without a retry; generating again helps once the limit is raised or
  resets. Clients that treat the code set as closed must accept the new
  value.
- **Added** `largeRuns { runs, units }` to `read-spend`, present on a day
  with a run that took more than one unit. `startedRuns` now counts units:
  one per run, plus one per part of a large pull request briefed in parts.
- **Added** `generation.startedAt` and `generation.parts { done, total }`
  to `read-pull`, present only while a run holds the row: when the run's
  attempt started (ISO 8601), and, once a large pull request's run planned
  its parts, how many of them are done. The Inbox never fills either.

## dev (2026-10-26)

- **Renamed** the env var `MERGEBRIEF_URL_BOX_TOKEN` to
  `MERGEBRIEF_URL_FALLBACK_TOKEN`, and the api and worker log event
  `evt: "url-box-token.owner.fail"` to `evt: "url-fallback-token.owner.fail"`
  (same level and fields). The old key, set and non-empty, logs one warning
  naming the new key and is ignored. No response shape changes.

## dev (2026-10-24)

- **Added** `regenerate-brief`,
  `POST /api/repos/:repoId/pulls/:prNumber/regenerate`, classified
  `external-write`: queues a fresh run of the pull request's current head
  when it failed in a way a rerun can help, and answers `202` with no body.
  The run spends model budget and ends in a PR comment. It needs push access,
  which it confirms with GitHub at the request (`502 github-unavailable` when
  GitHub cannot answer), and a repository in an App installation (404
  otherwise), and answers
  `409 generation-held` while a run holds the head and
  `409 generation-not-regenerable` when the pull request is closed or merged,
  the head neither failed nor waits for its trigger approval, failed with
  `diff-too-large`, `output-secret` or `provider-refusal`, or already has a
  stored brief.
- **Added** `awaiting-trigger` to `generation.status` on `read-pull`,
  `list-inbox` and `read-generation-claims`: a pull request whose author the
  repository does not trust waits for a collaborator with push access to
  approve its runs, and no brief generates until then. Not a failure:
  `errorCode` is null on `read-pull` and `list-inbox`, absent on
  `read-generation-claims`, and no attempt is consumed. Clients that treat the
  status set as closed must accept the new value.
- **Changed** `regenerate-brief` also acts on an `awaiting-trigger` head, a
  pull request whose author's pushes wait for a collaborator. From a browser
  session it confirms the caller's push access with GitHub at the click
  (`404` without it, `502 github-unavailable` when GitHub cannot answer),
  records the caller as the pull request's trigger approval and queues the
  run, after which every push is briefed as usual. A Bearer token
  on such a head gets `403 human-only` and writes nothing; a failed head
  still accepts a token.
- **Added** `viewerCanPush` on `read-pull`
  (`GET /api/repos/:repoId/pulls/:prNumber`): the viewer's push access alone,
  where `viewerCanResolve` is push or authorship. A client gates
  `regenerate-brief` on it together with `appInstalled`.
- **Added** `headBriefStored` on `read-pull`: the latest brief is for
  `headSha`, on any base, which is what `briefAvailable` meant before.
- **Changed** `briefAvailable` on `read-pull` now means a brief is stored
  for the pull request's current base and `headSha`, the test
  `regenerate-brief` applies (was: the latest brief is for `headSha`, on any
  base). On a pull request retargeted after its head was briefed, a client
  that still reads `briefAvailable` reports no brief while the brief exists;
  `headBriefStored` keeps the old meaning.

- **Added** `stalled` to `generation.waitReason` on `read-pull`: the head
  is `pending` but its queued job used every attempt and no takeover is
  queued, so nothing runs it until a new trigger. A client that does not
  know the value shows its generic pending line.
- **Changed** `generation.waitReason` on `read-pull` is absent while a spent
  job's takeover is scheduled or running (was `waiting-for-slot`).

## dev (2026-10-23)

- **Changed** an instance config with no `spend.maxGenerationsPerDay` caps
  the Instance at 300 generations a day (was uncapped), so `GET /api/spend`
  reports `cap: 300` there. `maxGenerationsPerDay: unlimited` keeps the old
  uncapped behaviour and leaves `cap` out.
- **Changed** a token rotation GitHub does not answer (no answer within 10
  seconds, a network error or a 5xx) answers `502 github-unavailable` on any
  route that reads with the viewer's token (was `401 unauthorized`, and a
  browser session was deleted). Every session and API token is kept, so a
  retry can succeed. A request that waits more than 2 seconds behind another
  refresh of the same sign-in answers the same 502.
- **Changed** a token rotation GitHub refuses deletes every browser session
  from that sign-in and revokes every API token minted from it, then answers
  `401 unauthorized` (was: only the browser session making the request was
  deleted). The CLI's existing answer to a 401 asks for a fresh token.
- **Changed** a stored GitHub token the instance's session key cannot open
  or seal, on any request or rotation, answers `500 internal-error` and
  keeps the session (was `401 unauthorized` with the browser session
  deleted).
- **Changed** a rotation GitHub refuses for the App's own credentials or
  settings (a wrong client secret, any other client-config OAuth error, or
  tokens that do not expire) answers `500 internal-error` and keeps every
  session and API token (was `401 unauthorized` with the browser session
  deleted). Only GitHub refusing the refresh token itself
  (`bad_refresh_token`) ends the sign-in.

## dev (2026-10-20)

- **Added** `search-mention-suggestions`,
  `GET /api/repos/:repoId/mention-suggestions?q=<text>`: the users and teams
  the viewer can mention in the repository, as `{users:[{login, name?,
  avatarUrl}], teams:[{combinedSlug, name}]}`. `q` is at most 140 characters.
- **Added** `resolve-mention-targets`,
  `GET /api/repos/:repoId/mention-targets?targets=<login,org/slug,...>`: which
  of up to 50 targets GitHub shows the viewer, as `{users:[login],
  teams:[org/slug]}` in GitHub's casing.

## dev (2026-10-19)

- **Added** `read-spend`, `GET /api/spend`, for the Instance's Operators
  (403 `operator-only` otherwise): the UTC day's `startedRuns`, the daily
  `cap` (absent when uncapped), `dayStartedAt` and `resetsAt`.

- **Added** `read-generation-claims`,
  `GET /api/repos/:repoId/pulls/:prNumber/generation`: the current head's
  `claims` against `claimLimit`, `exhausted`, the stored `errorCode` and
  `errorParams`, and the `takeover` job (`scheduled` with `runsAt`,
  `running` or `spent`). No `generation` before the first brief is queued.

- **Added** the wire code `operator-only` (403): an operation for the
  Instance's Operators refuses any other principal, session or API token.
- **Added** `operator` (boolean) on `GET /api/auth/session`: whether the
  config's `operators` list names the viewer.

- **Changed** `GET /api/inbox` and `GET /api/repos/:repoId/pulls/:prNumber`
  read installation pull requests live too, on the viewer's token, as a
  backstop for a webhook that never arrived: an open installation row's
  `draft`, `state`, `title` and author can change on read, and its
  `behind` can now be true. Url rows are still read first, for up to two
  seconds across both. A live read never queues a generation.
- **Changed** `GET /api/inbox` and `GET /api/repos/:repoId/pulls/:prNumber`
  pick a pull request's current `generation` by when a trigger last named
  its head, not by its last status write: an older head's run that finishes
  after a newer push no longer shows as the pull request's brief.

## dev (2026-10-12)

- **Changed** every `/api/*` request body is capped at 1 MiB: a larger one,
  declared or streamed, answers `413 request-too-large` before the session
  layer runs, so no credential is checked. Before, an oversized
  unauthenticated POST answered 401 and an oversized signed-in write was
  parsed or answered 400. `POST /api/repos/:repoId/pulls/:prNumber/attachments`
  is exempt and keeps its own larger upload cap.
- **Removed** `catalogFingerprint` from `GET /api/capabilities`, and
  `serverCatalogFingerprint`, `cliCatalogFingerprint` and `fingerprintMatch`
  from `mergebrief capabilities --json`. Removed before the first release,
  so no shipped client reads them. The version number is the skew signal;
  `--require` still checks the operations an agent needs.
- **Removed** the error codes `app-not-installed`, `generation-failed`,
  `generation-unavailable` and `generation-config`, which no route emitted,
  and the `params` field of the error body: every `/api/*` error body is now
  `{ error, code }`. Removed before the first release, so no shipped client
  reads them.
- **Changed** archive to `POST /api/repos/:repoId/pulls/:prNumber/archive`
  (was `PUT` on the same path) and unarchive to
  `POST /api/repos/:repoId/pulls/:prNumber/unarchive` (was `DELETE` on
  `.../archive`). Both answer `204` with no body (was `200 { ok: true }`).
  The old `PUT` and `DELETE` on `.../archive` are removed before the first
  release and now answer `404`.
- **Changed** `DELETE /api/repos/:repoId/pulls/:prNumber`,
  `DELETE /api/inbox/:repoId/:prNumber` and
  `DELETE /api/repos/:repoId/attachments` to answer `204` with no body (was
  `200 { ok: true }`). Methods, paths and error answers are unchanged.
- **Changed** the Review Session writes that echoed their request to answer
  `204` with no body: `PATCH` and `DELETE`
  `/api/repos/:repoId/pulls/:prNumber/session/comments/:draftId` and
  `PUT .../session/comments/:draftId/anchor` (were `200 { draftId }`), and
  `PUT .../session/groups/:groupId/classification` (was
  `200 { changeGroupId, category }`). Removed before the first release.
  `mergebrief draft update|reanchor|delete` and `reclassify` now print
  nothing on success and exit 0.
- **Changed** `POST .../session/risks/dismiss`, `.../risks/address` and
  `.../risks/reopen` to answer `200 { count }` (was `200 { flags }`, the
  same number under a new name). Removed before the first release;
  `mergebrief risk dismiss|address|reopen` relays `{"count":n}`.
- **Removed** the `set-chunk-read` operation,
  `PUT /api/repos/:repoId/pulls/:prNumber/session/chunks/:chunkId/read` with
  body `{ read }` answering `200 { chunkId, read }`. Removed before the first
  release; the old `PUT` now answers `404`.
- **Added** `mark-chunk-read`, `POST .../session/chunks/:chunkId/read`, and
  `mark-chunk-unread`, `POST .../session/chunks/:chunkId/unread`. Neither
  takes a body; both answer `204` with no body and keep the old operation's
  `private-write` classification and policy. `mergebrief chunk-read` sends
  the first, `--unread` the second, and prints nothing on success.
- `POST .../session/comments` (`201 { draftId }`) and
  `PUT .../session/outcome` (`200 { outcome }`, read back off the stored
  session) are unchanged.
- **Changed** `POST /api/repos/:repoId/pulls/:prNumber/ready` to answer
  `204` with no body (was `200 { draft: false }`, an echo of the request).
  Removed before the first release. `mergebrief ready` now prints nothing
  on success and exits 0.
- **Changed** `POST /api/generate` to answer `202 { repoId, prNumber }`
  (was `200` with the same body): the request queues generation in the
  worker. `mergebrief generate` relays the body verbatim. A `url` longer
  than 500 characters is still a deterministic `400 invalid-request`.
- `POST /api/repos/:repoId/pulls/:prNumber/review` (`201 { reviewId,
  commentsDegraded, commentsFolded, commentsTotal }`) is unchanged.
- **Changed** `DELETE /api/auth/tokens/:id` to answer `200 { apiToken }`
  (was `200 { ok: true, apiToken }`) and `DELETE /api/auth/sessions` to
  answer `200 { revoked }` (was `200 { ok: true, revoked }`). Removed before
  the first release.
- **Changed** `POST /api/version/dismiss` and `POST /api/auth/logout` to
  answer `204` with no body (were `200 { ok: true }`). Logout now also sends
  `cache-control: no-store`. Removed before the first release.
- **Changed** `GET /api/auth/session` to answer `200 { viewer }` (was
  `200 { ok: true, viewer }`). Removed before the first release.
- **Changed** `POST /api/auth/tokens` to refuse a whitespace-only `name` with
  `400 invalid-request`, and to store the name trimmed; the 100-character
  cap counts the trimmed name. `DELETE /api/auth/tokens/:id` with an id past
  the `int8` range answers `404` (was `500`).
- `POST /api/auth/tokens` (`201 { token, apiToken }`) and
  `GET /api/auth/tokens` (`200 { tokens }`) are unchanged.

## dev (2026-10-11)

- **Added** `authorLogin` (string | null) on `GET /api/repos/:repoId/pulls/:prNumber`
  and on each `GET /api/inbox` item: the PR author's GitHub login, `null`
  when the stored row has none. A client that predates it ignores the field.
- **Added** the api and worker log event `evt: "url-box-token.owner.fail"`
  (level `error`, fields `status`, `code`): GitHub refused
  `MERGEBRIEF_URL_BOX_TOKEN` at boot, so it serves nobody until the token is
  replaced and the process restarts. The token now serves only the GitHub
  account that owns it; `MERGEBRIEF_URL_BOX_TOKEN_REVIEWERS` is no longer
  read. No response shape changes.
- **Added** the wire code `signed-out` (401): a cookie request with no
  session cookie, an unknown session or an expired one answers
  `401 signed-out` (was `401 unauthorized`), so a browser can tell a
  session that is gone from a live one GitHub refused. A refused Bearer
  token and every other 401 still answer `unauthorized`.
- **Changed** the check order under `/api/repos/:repoId/pulls/:prNumber`:
  a pull request this instance holds no row for answers `404 not-found`
  before the body or query is read (a malformed body was `400`), and a
  malformed `:prNumber` answers 404 like a malformed repo id (was `400`).
  `DELETE .../pulls/:prNumber` answers 404 for a missing row before the
  admin check (a non-admin got `403 repo-admin-only`).
- **Changed** a Bearer token on a human-only operation answers
  `403 human-only` before its input is validated (a malformed body or PR
  number answered `400` first). Human-only: deleting a pull request's
  briefs on either route, editing a draft's anchor, deleting a draft,
  dismissing, addressing or reopening a risk, purging attachments, and
  dismissing the version notice.
- **Changed** the per-repo gate in front of every `/api/repos/:repoId/*`
  route: a GitHub outage, rate limit or failed request at the access check
  answers `502 github-unavailable` (was 404). It is never cached and never
  tried on the operator token. A 404 there now always means GitHub refused
  access or the repository is gone, so a client can tell "try again" from
  "you lost access".
- **Changed** a GitHub 401 that survives the request's token refresh answers
  `401 unauthorized` (was 404 at the gate, 502 on the reads below). The
  refreshed token is the one GitHub rejected, so signing in again is the
  fix. Affects the gate and `GET .../pulls/:prNumber/diff`, `.../stack`,
  `.../file-range` and `.../attachments/:assetId`. The session is kept.
- **Changed** a GitHub 403 on `GET .../pulls/:prNumber/diff` and
  `GET .../pulls/:prNumber/conversation` answers `404 not-found` (was 502),
  and on `GET /api/repos/:repoId/collaborators` the same (was 502). A read
  collapses a refusal to absence like the gate does; only an outage is 502.
  The conversation read on an App-installed repository still answers an App
  credential 401 as `502 github-unavailable`: a sign-in cannot repair the
  instance's own credential.
- **Changed** a GitHub 403 on `POST .../pulls/:prNumber/comments` (publish
  a draft now) answers `403 github-permission` (was 404), as a review
  submit already does. The viewer proved access at the gate and the fresh
  re-resolve, so the refusal is their permission to comment, not absence.
  The draft's claim is released as before.
- **Changed** a GitHub 403 whose message names a secondary rate limit, with
  no `retry-after` and budget left in `x-ratelimit-remaining`, answers
  `502 github-unavailable` like any other rate limit (it was read as a
  permission refusal: `404 not-found` or `403 github-permission`).
- **Changed** the `error` line of `github-unavailable` reads
  `github is unavailable or rate limited` (was `upstream error`). The code
  and status are unchanged.

## dev (2026-10-06)

- **Added** `attempts-exhausted` to the generation failure codes a
  generation's `errorCode` carries: the head used all its claims since its
  last trigger and will not retry until a new trigger arrives. It carries no
  `detail`. A client that predates it renders the generic failed line.
- **Added** `maxAttempts` to the worker log event `job.retries.exhausted`,
  which now also fires when a head's claims are spent.

## dev (2026-10-04)

- **Added** `429 attachment-limit-reached` on
  `POST /api/repos/:repoId/pulls/:prNumber/attachments`: each reviewer may
  upload 10 files or 30 MB per 10 minutes by default (operator-set through
  the `attachments` block of `mergebrief.config.yaml`), cookie and Bearer counted together, per
  api replica. The answer is `no-store` and carries `Retry-After` in whole
  seconds until the reviewer's window ends. A client that attaches in bulk
  should stop on it and retry after that delay.

## dev (2026-09-27)

- **Added** `POST /api/repos/:repoId/pulls/:prNumber/attachments`
  (`upload-attachment`), behind the per-PR gate, App-installed repositories
  only: the raw bytes of one PNG, JPEG, GIF or WebP image (10 MB cap,
  `content-type` declares the type and the bytes must agree) are committed
  to the repository's `mergebrief/attachments` branch on the App's token,
  and the answer is `201 { url }`, the GitHub blob URL a comment carries.
  External write: a Bearer principal at `external-write` may call it. Two
  wire codes ride with it: `403 attachments-disabled` when a rule on the
  branch refuses the push, and `400 attachment-unsupported-type`; an App
  that may not push at all (Contents left read-only, an archived
  repository) answers the existing `403 github-permission`.
- **Added** `GET /api/repos/:repoId/pulls/:prNumber/attachments/:assetId`
  accepts `<uuid>.<ext>` as well as a bare asset id, serving a file from the
  attachments branch with the viewer's token.

## dev (2026-09-24)

- **Added** `PUT` and `DELETE /api/repos/:repoId/pulls/:prNumber/archive`
  (`archive-pull`, `unarchive-pull`), behind the per-PR gate: the viewer's
  own archive of one inbox row, per reviewer, anchored on the latest
  brief's head. A brief at a new head lifts it; a brief at the same head,
  a retarget, does not. Private writes: a Bearer principal at
  `private-write` or above may call them.
- **Added** `archived` on `GET /api/inbox`: `hide` (the default) leaves the
  viewer's archived rows out of the page, the total and the repositories;
  `only` lists nothing else. `counts` never includes an archived row in
  either view. The response carries `archivedTotal`, the viewer's archived
  rows whatever the filters or the view, beside `total`.
- **Added** `DELETE /api/repos/:repoId/pulls/:prNumber` (`delete-pull`),
  behind the per-PR gate: erases one pull request's briefs and everything
  hanging off them. Cookie only (`human-only` for a Bearer principal). An
  installation row needs `permissions.admin` on a fresh read of the
  repository with the viewer's token, else 403 `repo-admin-only`. The
  route is App-only: an owner world, the operator-PAT rung included, is a
  404, and a pasted-URL row is `delete-own-pull`'s. When an admin deletes
  an installation row and also holds a pasted-URL row for the same pull
  request, both go. The purge's audit row names the reviewer.
- **Added** the wire code `repo-admin-only` (403).
- **Changed** `DELETE /api/inbox/:repoId/:prNumber`: the operation is
  `delete-own-pull` (was `delete-inbox-item`), so an audit or access ledger
  query on the old id stops at this release; cookie only now (`human-only`
  for a Bearer principal, which could call it before); and the purge's
  audit row names the reviewer (was the App). The path, the owner-only
  scope and the absence of any GitHub call are unchanged: a pasted row
  whose repository nobody can read any more still goes, and a row in any
  installation, or another reviewer's paste, is an indistinguishable 404.
- **Added** `viewerCanDelete` on `GET /api/inbox` items: true on the
  viewer's own pasted-URL rows, and on an installation row when the
  viewer administers its repository as GitHub listed it.
- **Added** `asOf` on `GET /api/repos/:repoId/pulls/:prNumber/stack`: for a
  merged or closed pull request the live open list no longer resolves a
  stack for, `stack` is the last one recorded on the row and `asOf` is the
  ISO time it was recorded. An open pull request without live neighbours
  still answers `stack: null` and no `asOf`; open or closed is GitHub's
  answer on the read, not the stored row state. Every live resolve is
  folded into the row's record, and the worker folds in the stack it sees at
  generation too: a chain that lost merged ancestors gets them grafted back,
  so a closed pull request answers the full chain it was part of, and
  `asOf` is when the record last changed, not the last read.
- **Changed** the stored fallback for `stack` on `GET /api/inbox` items: a
  merged or closed row the live open list no longer holds now keeps the
  last stack recorded on the pull request row rather than the snapshot
  inside its latest brief body. An open row without a live entry, including
  one whose list GitHub refused, is `null`: the same rule the brief header
  applies, since an open pull request the list does not place has no stack.
  Rows never read since the column landed report `null` until the next
  brief read or generation records one.
- **Changed** the reviewer session cookie is `__Host-mergebrief_session` (was
  `rs_session`) and the OAuth state cookie `__Host-mergebrief_oauth_state`. Both are
  `Secure` unconditionally, and the prefix forbids a `Domain` attribute, so a
  sibling subdomain on the same apex can no longer shadow them. Every
  signed-in reviewer signs in again once after upgrading; the old session
  rows fall to the expiry sweep. Bearer clients are unaffected.
- **Changed** a cookie-authenticated `POST`, `PUT`, `PATCH` or `DELETE`
  (`POST /api/auth/logout` included) now needs `Sec-Fetch-Site:
  same-origin` or an `Origin` equal to `PUBLIC_BASE_URL`'s origin, and
  answers 403 `forbidden` otherwise. Browsers send one of the two on every
  such request, so a page served from `PUBLIC_BASE_URL` is unaffected; a
  script driving the API with a session cookie sets one of them. Bearer
  requests are exempt. `PUBLIC_BASE_URL` must now parse as an absolute
  `http(s)` URL, checked at boot.
- **Added** `DELETE /api/auth/sessions` (`revoke-sessions`, private-write):
  revokes every session of the signed-in reviewer, the caller's own
  included, clears the cookie and answers `{ ok: true, revoked }`.
  Cookie-only like the token surface, so a Bearer token cannot sign its
  owner out; a token minted off one of the revoked sessions keeps working.

## dev (2026-09-22)

- **Added** `layout` query on `GET /api/inbox`: `folded` (the default) leads
  with the rows that need the viewer before the sort; `mixed` orders the
  page by the sort alone. Numbered pages follow the layout, so a layout
  change is read from page one.

## dev (2026-09-21)

- **Changed** `counts` on `GET /api/inbox`: the four review-state totals now
  cover only the open, non-draft rows the viewer can see. A merged, closed
  or draft pull request no longer counts as new or changed, whatever the
  status filter shows. The viewer's own rows carried no state before and
  still carry none.
- **Fixed** `viewerIsAuthor` and `reviewState` on `GET /api/inbox` items and
  `viewerIsAuthor` on `GET /api/repos/:repoId/pulls/:prNumber` for a url row
  ingested before its author was recorded: the live read now writes the
  author GitHub names, so the viewer's own row stops reading as new to them
  once it is read again.
- **Changed** `stack` on `GET /api/inbox` items: for a pull request GitHub
  still lists as open, the position now comes from the repository's live
  open-PR list, read with the viewer's token and cached per session for a
  minute, the same read `GET /api/repos/:repoId/pulls/:prNumber/stack`
  makes. A row the list no longer holds, or whose list GitHub refused,
  keeps the position stored with its latest brief, as before; a row the
  list holds as a fork or on its own is `null` even when a stored position
  said otherwise. A url row's list is read under the name its last
  successful live read recorded after matching the repository id; a row
  GitHub no longer shows the viewer keeps its stored position.

## dev (2026-09-20)

- **Added** `viewer` on `GET /api/auth/session`: `{ login, avatarUrl }` for
  the signed-in reviewer, the same shape the Inbox response carries, so a
  header can show who is signed in without listing anything.
- **Added** `GET /api/inbox` (`list-inbox`): the viewer's pull requests
  across every installation they reach plus their own pasted-URL rows, as
  numbered pages of 25 (`items`, `page`, `pageSize`, `total`, no `hasNext`;
  a page past the end returns no items with the true total). Query keys
  `page`, `sort` (`updated` | `generated`), `state` (repeatable: `open`,
  `draft`, `merged`, `closed`; default open and draft), `repo`, `review`
  (`new`, `in-progress`, `reviewed`, `updated`), `author` (`mine`,
  `others`, `all`), `installation`. Each item carries `reviewState`,
  `behind`, `unreachable`, `generation`, `latestBriefAt`, `githubUpdatedAt`
  and `stack`; the response carries `counts`, `viewer`,
  `reachableInstallations` and `repositories` (every repository the
  viewer's rows name, unfiltered, sorted by slug, at most 100: the
  Repository filter's vocabulary) and `installUrl` (the App's
  new-installation page, or null when the instance set no
  `GITHUB_APP_SLUG`). A GitHub failure on the installations check
  fails the list with `github-unavailable`. Pasted-URL rows are read live
  first, for up to two seconds.
- **Added** `DELETE /api/inbox/:repoId/:prNumber` (`delete-inbox-item`),
  the owner-delete of a pasted-URL row.
- **Removed** `GET /api/pulls` (`list-pulls`), `GET /api/briefs`
  (`list-url-briefs`) and `DELETE /api/briefs/:repoId/:prNumber`
  (`delete-url-brief`): the Inbox and its delete replace all three, and
  `mergebrief pr` already reads `GET /api/inbox`.
- **Removed** `GET /api/auth/installations` and `POST /api/auth/installations`
  with their operation ids `list-installations` and `select-installation`.
  No credential holds a current installation: every gated request resolves
  the installation from the repository it names, among the installations the
  viewer can reach, and an API token reaches every one of them.
- **Changed** `POST /api/auth/tokens` no longer takes `installationId`; a
  body carrying it is accepted and the field ignored. Token views on the
  mint and list responses no longer carry `installationId`. A pre-release
  change with no compatibility value: a cached web bundle shows its
  generic token-list failure until it reloads.

## dev (2026-09-18)

- **Added** an optional `generation.waitReason` on
  `GET /api/repos/:repoId/pulls/:prNumber`: `debouncing` while the queued
  job's start time is still ahead, `waiting-for-slot` once it is due and no
  worker slot has claimed it. Present only while the generation is `pending`
  and its job is unclaimed; absent otherwise, and never on `GET /api/pulls`
  or `GET /api/briefs` rows. No timestamp is exposed. A client that does not
  know the field, or a value in it, shows its generic pending line.

## dev (2026-09-17)

- **Added** `GET /api/auth/session`: answers `{ "ok": true }` for a request
  carrying a live session cookie, otherwise the session gate's hint-free
  401. Cookie-only like the rest of `/api/auth/*`; a Bearer token is
  ignored. The web app's development-only file-brief readers gate on it.

## dev (2026-09-15)

- **Changed** the instance config key `spend.dailyGenerationCap` is now
  `spend.maxGenerationsPerDay`, and the cap counts generations across every
  repo the instance serves instead of per repo. `spend.perRepo` is removed;
  a file still carrying either old key refuses boot (the block is strict).
  The `capped` status and the `spend.cap.trip` event are unchanged, `repo`
  field included. Pre-release rename with no compatibility value.

## dev (2026-09-14)

- **Changed** the `generation.status` wire value `queued` is now `pending`: a
  Job is queued, a Generation is pending. Pre-release rename with no
  compatibility value, so a client matching on `queued` must be updated.

## dev (2026-09-11)

- **Added** `GET /api/repos/:repoId/pulls/:prNumber/file-range?ref&path&from&to`
  → `{path, ref, from, to, lines, totalLines}`: one file's line window at a
  ref, read live with the viewer's token behind the per-PR gate, `no-store`.
  Backs hunk-edge expansion in the diff view. `from`/`to` are 1-based
  inclusive and both ends clamp to the file, so `lines` always holds
  `to - from + 1` entries and a window past the end answers
  `from = totalLines + 1`, `to = totalLines`. A span wider than 400 lines is
  a 400 `invalid-request`. `ref` is a 40-hex commit SHA, never a branch name,
  so a push cannot serve newer lines at the old line numbers; `path` must be
  repo-relative with no empty, `.` or `..` segment and no control character.
  A path absent at that commit is 404 `file-not-found` (told apart from the
  gate's bare 404 for a repo the reader may not see); a blob over 1 MB is 413
  `file-too-large`; a blob that is not text is 400 `file-not-text`.
- **Added** wire error codes `file-not-found` (404), `file-too-large` (413)
  and `file-not-text` (400).

## dev (2026-08-21)

- **Added** `GET /api/capabilities` → `{operations:[{id, kind,
  classification, endpoint}], catalogFingerprint}`: the registered
  product-operation catalog served as data (id-sorted, `no-store`,
  session-gated on both presentation channels). `catalogFingerprint` is the
  sha256 hex of the committed `product-operations.manifest.json` bytes, so
  a client can detect catalog skew without diffing descriptor lists. Backs
  the `mergebrief capabilities` fail-closed compatibility check (exit 6).

## dev (2026-08-16)

- **BREAKING**: the installation-switch endpoint renamed
  `POST /api/auth/installation` → `POST /api/auth/installations`, so both
  multi-org operations share one prefix (`GET /api/auth/installations` is
  unchanged). The request body, response shape, status codes, and
  cookie-only presentation rule are all unchanged; only the path moved.
  The old singular path now 404s. Before the first release, with no
  adopters, so it ships as a straight rename rather than expand/contract.

## dev (2026-08-03)

- **Added** `capped` to `generation.status` on the PR-view/list responses
  (`generation.status`): the repo hit the instance's daily generation cap
  (`spend.dailyGenerationCap`) and the run was skipped. Terminal, and NOT a
  failure: `error` is null and no attempt is consumed. Clients that treat
  the status set as closed must accept the new value; clients that only
  branch on `succeeded`/`failed` see it as "neither", which is correct.
- **Added** the worker log event `evt: "spend.cap.trip"` (level `warn`,
  fields `repo`, `prId`, `headSha`, `cap`, `dayUtc`), one line per capped
  skip. The event name was reserved by the logging design; it ships at
  `warn`, not the reserved `error`.

## dev (2026-07-21)

- **BREAKING**: the per-request access-log line renamed `evt: "read"` →
  `evt: "api.access"` (before the first release, with no adopters). The line
  also gains `reqId` and a `msg` field, and levels render as string labels
  (`"level":"info"`). Anything scripted against `evt:"read"` must move to
  `evt:"api.access"`.
- **BREAKING**: the compose web healthcheck moved `/` → `/healthz`.
  Operator probes pointed at `/` still work (it serves the app) but the
  documented health endpoint is now `/healthz`.
- **Added** `GET /healthz` (static liveness) and `GET /readyz` (readiness:
  app composition + `SELECT 1`), bare top-level paths outside `/api`,
  unauthenticated, constant `{"ok":bool}` JSON. `/readyz`
  answers 503 when the database is unreachable; compose and orchestrators
  must probe `/healthz`, never `/readyz`.
- **Added** `X-Request-Id` handling on `/api/*`: a valid inbound id
  (charset/length-guarded) is accepted and echoed on the response; a UUID is
  minted and echoed otherwise.
- **BREAKING**: all `/auth/*` routes moved under `/api/auth/*` so the app
  registers ONE external path namespace: `/auth/github` →
  `/api/auth/github`, `/auth/github/callback` → `/api/auth/github/callback`,
  `/auth/logout` → `/api/auth/logout`, `/auth/tokens[/:id]` →
  `/api/auth/tokens[/:id]`, `/auth/installation[s]` →
  `/api/auth/installation[s]`. Old paths now 404 (SSR page router).
  **Every registered GitHub App must update its OAuth callback URL** to
  `<PUBLIC_BASE_URL>/api/auth/github/callback`.
- Bearer presentation rule adjusted with the move: Bearer is accepted on `/api/*` **except `/api/auth/*`**;
  auth management stays cookie-only, as before.

## dev (2026-07-09)

- **Added** `GET /api/version` → `{version}` (session-gated, both
  presentation channels).
- **Added** `GET /api/repos` → `{repos:[{repoId, fullName}]}`: the
  installation ∩ user-access intersection; flat, unpaginated, `no-store`;
  GitHub failure is a 401/502, never a DB-derived listing.
- **Added** Bearer-token presentation on `/api/*`
  (`Authorization: Bearer mergebrief_...`), a second channel over the same
  session machinery. `/auth/*` stays browser-only.
- **Added** `POST /auth/tokens`, `GET /auth/tokens`, and
  `DELETE /auth/tokens/:id` (browser-only token management).
