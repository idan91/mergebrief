# Troubleshooting

Find what you see in [the index](#find-your-symptom), then confirm the cause with the log line or status the entry names before you change anything.

Three habits apply to every fix below:

- **Read the last log line first.** `docker compose ps -a` shows what is down (without `-a` a stopped container is not listed), and `docker compose logs <service>` shows why. A process that refuses boot names the variable and the reason, never the value.
- **Apply each fix the way its file needs.** A `.env` edit and a `mergebrief.config.yaml` edit take different commands ([Apply a change](./configuration.md#apply-a-change)).
- **Some causes log only at `debug`.** Set `LOG_LEVEL=debug` in `.env`, run `docker compose up -d`, reproduce, then set it back.

## Find your symptom

### The stack won't start, keeps restarting, or is down

| You see | Go to |
| --- | --- |
| `up` fails with a Dockerfile-not-found error, or before anything starts | [The stack does not start](#the-stack-does-not-start) |
| `up` fails with `port is already allocated` or `address already in use` | [A host port is already in use](#a-host-port-is-already-in-use) |
| `api`, `worker` or `web` shows `Exited (0)` | [A service exits with code 0](#a-service-exits-with-code-0) |
| A service shows `Restarting (1)`, or its uptime keeps resetting | [A service keeps restarting](#a-service-keeps-restarting) |
| `docker compose up -d --wait` sits at `Waiting`, or ends with `dependency failed to start` | [`up --wait` stops at the api](#up---wait-stops-at-the-api) |
| `sorry, too many clients already` in a log | [Postgres refuses connections](#postgres-refuses-connections) |
| Everything worked, then the api lost its Neon database | [The Neon compute is suspended](#the-neon-compute-is-suspended) |
| Your proxy answers 502, or `/readyz` answers 503 | [The stack does not start](#the-stack-does-not-start) |
| The stack is down after a host reboot | [Start on boot](./compose.md#start-on-boot) |
| `db.version.ahead` in the api or worker log | [The database was recorded by a newer version](#the-database-was-recorded-by-a-newer-version) |

### You can't sign in

| You see | Go to |
| --- | --- |
| Signing in returns to the signed-out Home, with "Signing in didn't complete. Try again." | [Sign-in does not stick](#sign-in-does-not-stick) |
| "This GitHub account isn't allowed on this instance. Ask whoever runs it for access." | [A person is refused a brief or sign-in](#a-person-is-refused-a-brief-or-sign-in) |
| Sign-in fails on `http://` with a real hostname | [The browser refuses the `__Host-` cookie](#the-browser-refuses-the-__host--cookie) |
| GitHub reports a `redirect_uri` mismatch | [Sign-in does not stick](#sign-in-does-not-stick) |
| Every page answers 403 `forbidden host` | [Every request answers 403 forbidden host](#every-request-answers-403-forbidden-host) |
| Reads work, but posting, submitting or signing out answers 403 | [Writes answer 403 forbidden](#writes-answer-403-forbidden) |
| "That passphrase is wrong", or "Too many wrong passphrases" when an Operator adds a person or an account | [A settings save is refused for its passphrase](#a-settings-save-is-refused-for-its-passphrase) |
| Every GitHub-backed request answers 500 | [Requests answer 500 after a key change](#requests-answer-500-after-a-key-change) |
| One user's GitHub-backed requests answer 500 or 502, or one user is signed out, with `token.refresh.fail` or `token.refresh.unavailable` in the api log | [GitHub token refresh fails](#github-token-refresh-fails) |

### Webhooks

| You see | Go to |
| --- | --- |
| Deliveries answer 401 | [Webhook deliveries answer 401](#webhook-deliveries-answer-401) |
| Deliveries answer 400, 403, 413, 500 or 502 | [Other webhook answers](#other-webhook-answers) |
| `webhook reconcile: GitHub did not list deliveries` or `GitHub stopped listing deliveries part way` in the worker log | [The worker cannot list webhook deliveries](#the-worker-cannot-list-webhook-deliveries) |

### No brief, or a failed one

| You see | Go to |
| --- | --- |
| A delivery answers 200 but no brief appears | [No brief appears](#no-brief-appears) |
| "Brief available on demand", or "No brief for this push yet" | [No brief appears](#no-brief-appears) |
| "Brief generation failed", or an Entry comment reading "No brief for `<sha>`: generation failed." | [A brief failed](#a-brief-failed) |
| `run settings: the stored provider, model and effort do not parse` in the worker log | [The stored generator setting cannot be read](#the-stored-generator-setting-cannot-be-read) |
| `worker composition: invalid generator configuration` in the worker log, at `error`, with the worker still up | [The stored provider or model cannot run](#the-stored-provider-or-model-cannot-run) |
| The brief opens but the pull request has no Entry comment | [No Entry comment appears](#no-entry-comment-appears) |
| An amber warnings block, "Some brief text is longer than the length guidance", an unread ticket, or "...was too large to compare" | [The brief shows warnings](#the-brief-shows-warnings) |

### Other log lines

| You see | Go to |
| --- | --- |
| `connection.check` for the `github` Connection in the worker log | [GitHub refused the URL fallback token](#github-refused-the-url-fallback-token) |
| `connection.check` for a `notion` or `jira` Connection in the worker log | [A tracker refused its credential](#a-tracker-refused-its-credential) |
| `audit.fail` in the api log | [An audit row is missing](#an-audit-row-is-missing) |
| `artifact.check.fail` in the worker log | [A brief failed its write check](#a-brief-failed-its-write-check) |
| No version notice, and `update.check.fail` in the api log | [The update check fails](#the-update-check-fails) |

## The stack does not start

| You see | Cause | Fix |
| --- | --- | --- |
| `up` fails with a Dockerfile-not-found error | The image pull was denied or the registry was unreachable, and Compose fell back to building from source, which a release folder cannot do. | Run `docker compose pull` and read its error. |
| Compose rejects the `env_file` entries before anything starts | Docker Compose is older than v2.24.0, which added the `path` and `required` form the shipped files use. | Upgrade Docker Compose to v2.24.4 or newer ([Prerequisites](./README.md#prerequisites)). |
| Every compose command fails before anything starts, after you set `COMPOSE_FILE` | A file `COMPOSE_FILE` lists does not exist. | Fetch the file, or remove it from the list ([compose.md](./compose.md#external-postgres-managed-database)). |
| `api` and `worker` cannot connect to Postgres after you changed `POSTGRES_PASSWORD` | Postgres writes the role on its first start only. | Set the old value back, or change the role inside the container ([Change the Postgres password](./secrets.md#change-the-postgres-password)). |
| Boot is refused naming `sslmode` | A non-loopback `DATABASE_URL` carries neither `sslmode=verify-full` nor `sslmode=disable`. A provider's `sslmode=require` lands here. | Change it to `verify-full` ([compose.md](./compose.md#tls-verify-full-or-disable-sslmode-in-the-dsn)). |
| `api` or `worker` logs `unable to verify the first certificate` | The CA the DSN's `sslrootcert` names did not sign the database's certificate: a bundle for another region or provider. | Mount the provider's CA at the path the DSN names ([Store the connection string](./server-deployment.md#store-the-connection-string)). On RDS, use the bundle for the database's region. |
| `DATABASE_URL_FILE: cannot read file`, or `GITHUB_APP_PRIVATE_KEY_PATH: could not read the private key file` | The mounted file is missing, or UID 1000, the image's user, cannot read it. | Check the mount in `docker-compose.override.yml`, then `sudo chown 1000:1000` the file ([Store the connection string](./server-deployment.md#store-the-connection-string)). |
| `api` or `worker` exits 1 with `migration lock: still held` | Another process held the migration lock for the whole 5 minutes: a long migration, or a `DATABASE_URL` that reaches a transaction pooler. | A long migration finishes and the restart finds it done, so run `docker compose up -d --wait` again. If it repeats, use a direct or session-mode connection ([compose.md](./compose.md#external-postgres-managed-database)). |
| `api` or `worker` exits 1 naming a pending migration count | `MERGEBRIEF_AUTO_MIGRATE=false` and the database is behind the release. | Apply the migrations ([Upgrade with a restricted database role](./upgrade.md#upgrade-with-a-restricted-database-role)). |
| `api` or `worker` times out connecting to an external database | An IP allowlist without the host's address, a host without IPv6 reaching an IPv6-only endpoint, or a private endpoint the host cannot route to. | Check the provider's allowlist and endpoint. On RDS, check that **Connected compute resources** lists the instance ([server guide](./server-deployment.md#amazon-rds)). |
| `CREATE DATABASE` answers `must be able to SET ROLE` on a managed database | The admin role is not a member of the app role. | Run the `GRANT` in [the server guide](./server-deployment.md#private-database-in-the-same-cloud) first. |
| Your proxy answers 502 | The proxy cannot reach `web` on `127.0.0.1:3000`: `web` is not up, or the proxy's upstream names another port. | On the host, `curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/readyz`. No answer: read `docker compose ps -a` and `docker compose logs web`. A `200`: fix the proxy's upstream. |
| `http://localhost:3000/readyz` answers 503 | `web` is up but cannot reach the api, or the api cannot reach the database. | Read `docker compose logs api`. `curl -i localhost:3000/api/version` answering 401 means `web` and `api` are both up, so the database is the gap. |

## A host port is already in use

**You see:** `docker compose up` stops with `Bind for 127.0.0.1:5432 failed: port is already allocated`, or `listen tcp4 127.0.0.1:5432: bind: address already in use`. The same can happen on `3000`.

**Cause:** the bundled Postgres publishes `127.0.0.1:5432` and `web` publishes `127.0.0.1:3000`, and something on the host already holds that port: usually a local Postgres, or another compose project. "Port is already allocated" usually means another container holds it, and "address already in use" a process outside Docker. Find which:

```sh
docker ps --filter publish=5432
sudo lsof -iTCP:5432 -sTCP:LISTEN
```

**Fix:** stop the other holder, or move MergeBrief's host port in `docker-compose.override.yml` ([Moving a host port](./compose.md#moving-a-host-port)), then run `docker compose up -d --wait` again. Moving only the host side changes nothing inside the stack: `api` and `worker` still reach `postgres:5432` on the compose network.

## A service exits with code 0

**You see:** `docker compose ps -a` shows `api` or `worker` at `Exited (0)`. The `worker` has no HTTP surface, so that is the only sign, and webhooks keep answering 200 while no brief appears.

**Cause:** usually a configuration error. `api` and `worker` exit 0 on one, so compose's `restart: on-failure` leaves them down instead of restarting into the same error. A transient fault, such as a Postgres boot race or a provider that did not answer the boot check, exits 1 and restarts ([A service keeps restarting](#a-service-keeps-restarting)).

Read the last line of `docker compose logs worker`:

| Last line starts with | Cause | Fix |
| --- | --- | --- |
| `worker composition: invalid configuration` | A `.env` variable or the instance config is wrong; the line names each problem. In `.env`: a worker variable missing or malformed, such as `DATABASE_URL`, `WORKER_CONCURRENCY` or `PUBLIC_BASE_URL`; a variable whose setting moved into the config file (`HUGE_SPAN_RATIO: moved to generator.hugeSpanRatio in mergebrief.config.yaml`); or `GENERATOR_API_KEY_ENV: removed, unset it`. In `mergebrief.config.yaml`: a bad block the worker reads, such as `generator`, `retention`, `spend`, `triggerConditions`, `contextSources`, `trackers` or `linkFetch`, or `config file: not readable (EACCES)`, where UID 1000 cannot read the mounted file. | A variable: fix it, or delete it from `.env` and set the config key the line names, then `docker compose up -d`. A config key: fix the file and restart the services that read it ([Apply a change](./configuration.md#apply-a-change)). `EACCES`: `chmod 644 mergebrief.config.yaml`, then `docker compose restart api worker`. |
| `worker composition: invalid GitHub configuration` | A GitHub App variable is missing or malformed. | Fix it in `.env`, then `docker compose up -d`. |
| `worker composition: invalid tracing configuration` | An `OTEL_*` value is invalid while an endpoint is set ([observability.md](./observability.md#tracing)). | Fix the value, or unset the endpoint, then `docker compose up -d`. |
| `worker composition: invalid logging configuration` | `LOG_LEVEL` is not `error`, `warn`, `info` or `debug`. | Fix or remove the variable, then `docker compose up -d`. |
| `worker: stopped` | A plain stop, such as a host reboot. | `docker compose up -d`. To bring it back on its own after a reboot, see [Start on boot](./compose.md#start-on-boot). |

For `api`, read the last line of `docker compose logs api`:

| Last line starts with | Cause | Fix |
| --- | --- | --- |
| `api composition: invalid configuration` | An api variable is missing or malformed, such as `PUBLIC_BASE_URL`, `MERGEBRIEF_API_HOST` or `MERGEBRIEF_API_PORT`; the line names it. | Fix it in `.env`, then `docker compose up -d`. |
| `api composition: invalid GitHub configuration` | A GitHub App variable is missing or malformed. | Same. |
| `api composition: invalid persistence configuration` | `DATABASE_URL`, `DATABASE_URL_FILE`, `DATABASE_POOL_MAX` or `MERGEBRIEF_AUTO_MIGRATE` is invalid, such as a non-loopback `DATABASE_URL` without `sslmode=verify-full` or `sslmode=disable`, or a file the DSN names that cannot be read. | Fix it in `.env` and run `docker compose up -d`, or fix the mounted file and run `docker compose restart api worker`. |
| `api composition: SESSION_KEY_V1 is missing or invalid` (or the name `SESSION_KEY_REF` gives) | The session key is unset, not base64, or not 32 bytes. | Set it from `openssl rand -base64 32`, then `docker compose up -d`. On an instance with users, set the old value back instead ([If the session key changed or was lost](./secrets.md#if-the-session-key-changed-or-was-lost)). |
| `worker composition: SETTINGS_KEY_V1: ...` (or the name `SETTINGS_KEY_REF` gives) | The settings key is unset, not base64, or not 32 bytes, and the worker has a secret from `.env` to seal or a Connection to open. | Set it from `openssl rand -base64 32`, then `docker compose up -d`. On an instance that already holds a Connection, set the old value back instead ([If the settings key changed or was lost](./secrets.md#if-the-settings-key-changed-or-was-lost)). |
| `api composition: invalid instance policy` | A block the api reads from `mergebrief.config.yaml` is invalid: `drafts`, `spend`, `operators`, `allowed`, `attachments`, `audit` or `updateCheck`. The line names the key. | Fix the file, then `docker compose restart api worker`. |
| `api composition: invalid tracing configuration` | An `OTEL_*` value is invalid while an endpoint is set. | Fix the value, or unset the endpoint, then `docker compose up -d`. |
| `api composition: invalid logging configuration` | `LOG_LEVEL` is not `error`, `warn`, `info` or `debug`. | Fix or remove the variable, then `docker compose up -d`. |

A line `api composition: the instance names nobody` does not stop the api, but every sign-in is refused until `operators` names someone or the database's `allowed` lists do ([Who can sign in](./security-model.md#who-can-sign-in)).

## A service keeps restarting

**You see:** `docker compose ps -a` shows `Restarting (1)`, or the service's uptime starts over each time you look.

**Cause:** the service exits 1, and `restart: on-failure` starts it again. That is meant for faults a restart can outlast, so it loops until the cause clears. Read the last lines of `docker compose logs <service>`:

| Last line | Cause | Fix |
| --- | --- | --- |
| `api composition failed` or `worker: boot failed`, with an `err` naming a connection error | The database is unreachable, refused the connection, or is full. | Read the `err`: [Postgres refuses connections](#postgres-refuses-connections), [The Neon compute is suspended](#the-neon-compute-is-suspended), or the external-database rows in [The stack does not start](#the-stack-does-not-start). |
| `api composition: database schema is N migration(s) behind`, or `worker: boot failed` saying the same | `MERGEBRIEF_AUTO_MIGRATE=false` and the release's migrations are not applied. | [Upgrade with a restricted database role](./upgrade.md#upgrade-with-a-restricted-database-role). |
| `migration lock: still held after 300s` | A long migration, or a transaction pooler in `DATABASE_URL`. | See the `migration lock` row in [The stack does not start](#the-stack-does-not-start). |
| `worker: boot failed`, with an `err` naming `invalid generator configuration` and a `preflight` that failed or could not reach the provider | The provider's boot check of the key and model got no answer, or a 429 or 5xx. A restart can outlast that, so the worker exits 1 and compose starts it again; an unknown model starts the worker with every brief failing ([The stored provider or model cannot run](#the-stored-provider-or-model-cannot-run)), and a refused key starts the worker with its Connection marked `failing`. | Check the provider's status page and the host's outbound route to it. The worker comes up by itself once the provider answers. |
| `web boot refused`, with a `reason` | `web` exits 1 on a bad value, unlike `api` and `worker`, so it restarts until fixed. Its values come from `docker-compose.yml`: `PUBLIC_BASE_URL` and the `OTEL_*` variables in `.env`. | Fix the value the `reason` names, then `docker compose up -d`. |

## `up --wait` stops at the api

**You see:** `docker compose up -d --wait` shows `Container <project>-api-1 Waiting` for minutes, or ends with `dependency failed to start: container <project>-api-1 exited (0)` or `... is unhealthy`.

**Cause:** `web` starts only once `api` is healthy, and `api` does not listen until its migrations finish. The api's health check allows a 5-minute start period for that, so `--wait` waits through it:

- **Still `Waiting`:** a long migration, or another process holding the migration lock. `docker compose logs api` shows `migration lock: another process is migrating, waiting`, then a `migration lock:` warning every 30 seconds. Let it finish; it exits 1 after 5 minutes if the lock never frees.
- **`exited (0)`:** a configuration error ([A service exits with code 0](#a-service-exits-with-code-0)).
- **`is unhealthy`:** the api keeps failing at boot ([A service keeps restarting](#a-service-keeps-restarting)).

**Fix:** fix what the log names, then run `docker compose up -d --wait` again.

## Postgres refuses connections

**You see:** `sorry, too many clients already`, or `remaining connection slots are reserved`, inside an `err` in `docker compose logs api worker`. On the bundled database, `docker compose logs postgres` shows the same text after `FATAL:`. At boot the service restarts; while running, requests answer 500 and jobs fail and retry.

**Cause:** the pools of every api and worker, plus migrations, `psql` sessions and backups, ask for more connections than Postgres's `max_connections`. Each worker opens more than twice the connections an api does, so adding workers is the usual trigger. A managed provider also reserves some connections and may cap them by plan.

**Fix:** compute the budget and fit it under the limit, by lowering `DATABASE_POOL_MAX` or raising the limit ([Size the connection budget](./data-and-scaling.md#size-the-connection-budget)), then `docker compose up -d --wait`.

## The Neon compute is suspended

**You see:** an instance on Neon that worked stops reaching its database: `/readyz` answers 503, `api` and `worker` log connection errors, and a restart keeps failing.

**Cause:** the project used up its compute allowance. The worker runs a scheduled job every minute to rescue stranded briefs, so the compute is not expected to scale to zero, even when nobody uses the instance. On Neon's Free plan, once the month's allowance runs out Neon suspends it until the next billing period ([the server guide's Neon section](./server-deployment.md#neon)).

**Fix:** check the project's compute and usage in the Neon console. Move to a paid plan, or wait for the next period. Once the compute answers, `api` recovers on its own, and a `worker` stuck restarting comes back with `docker compose up -d`.

## The database was recorded by a newer version

**You see:** `api` or `worker` logs `warn` `database was last recorded by a newer version`, with `evt: db.version.ahead`, `db` and `running`.

**Cause:** this release booted against a database a newer release last recorded. After a [rollback](./upgrade.md#roll-back), that is expected: one line from whichever service records its version first, or one from each. The services keep running.

**Fix:** nothing after a one-release rollback. Without a rollback, check `docker compose exec api printenv SERVER_VERSION`: a stale `docker-compose.yml`, or a second instance pointed at the same database, would also log it. Two instances must never share a database.

## A person is refused a brief or sign-in

**You see:** "This GitHub account isn't allowed on this instance".

**Cause:** the account is not an Operator, is not in `allowed.users`, and is in no installation on a listed account ([Who can sign in](./security-model.md#who-can-sign-in)). An instance with no config file refuses everyone, you included, and the api logs `the instance names nobody` when it starts.

**Fix:** find the id in the api log's refusal line, or look it up ([Who can sign in](./security-model.md#who-can-sign-in)), and add it under `operators`, then run `docker compose restart api worker`. To let a single person in without making them an Operator, add them on the Settings page instead, which needs no restart ([Add or remove a person who may sign in](../use/reviewing.md#add-or-remove-a-person-who-may-sign-in)). An id under `allowed.users` or an organization under `allowed.accounts` in the file counts only when it was there at the api's first start ([`allowed`](./configuration.md#drafts-spend-operators-allowed)). Never take an id from someone else's link or message without checking whose it is. Under compose the file is the `mergebrief.config.yaml` beside `docker-compose.yml`; on the host it is the one at the repo root, unless `MERGEBRIEF_CONFIG` names another.

## A settings save is refused for its passphrase

**You see:** on **Settings**, **Instance**, **Access**, adding a person or an account opens "Enter the host passphrase to save", and then either "That passphrase is wrong. Check it and try again." or, under the list, "Too many wrong passphrases, so nothing was saved. Adding is locked for up to 15 minutes. Removing still works."

**Cause:** the host sets `SETTINGS_PASSPHRASE`, and the save carried a different value. The value counts exactly as `.env` holds it, capitals and spaces included. Five wrong tries within 15 minutes of the first wrong one lock every save that needs the passphrase for 15 minutes from the fifth, for every Operator, whoever made the tries ([Require a host passphrase for loosening changes](./security-model.md#require-a-host-passphrase-for-loosening-changes)).

**Fix:** read the value from the `.env` beside `docker-compose.yml` on the host and type it as written. When saves are locked, wait for the lock to end. The notice always says 15 minutes, even when fewer are left; the refused save's `Retry-After` response header holds the seconds that remain. Restarting the api does not clear the lock, because the count lives in the database. If you did not make the wrong tries, find who did. `actor_id` is the GitHub user id of the session that tried:

```sh
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "
  select occurred_at, actor_id, metadata->>'\''reason'\'' as reason, client
  from audit_log
  where metadata->>'\''reason'\'' like '\''settings-passphrase-%'\''
  order by occurred_at desc limit 20;"'
```

To stop asking for a passphrase, remove the line from `.env` and run `docker compose up -d`.

## Sign-in does not stick

The reviewer clicks Sign in with GitHub, approves, and lands on the signed-out Home again, usually with "Signing in didn't complete. Try again." and `?error=sign-in-failed` in the address bar.

| Cause | What the api logs | Fix |
| --- | --- | --- |
| The browser is on another origin than `PUBLIC_BASE_URL`, such as `http://localhost:3000` or the server's IP while `PUBLIC_BASE_URL` names your domain. GitHub sends the browser back to `PUBLIC_BASE_URL`, where the sign-in cookie set on the first origin does not exist. | `debug`: `sign-in refused: the state is missing or does not match` | Browse the `PUBLIC_BASE_URL` origin, or set `PUBLIC_BASE_URL` to the origin reviewers browse and update the App's callback URL to match. |
| Plain `http://` on a real hostname. | `debug`: the same line | See [the next entry](#the-browser-refuses-the-__host--cookie). |
| **Expire user authorization tokens** is unchecked in the App settings, so GitHub returns no refresh token. Every sign-in fails. | `debug`: `sign-in refused: GitHub rejected the code` | Check the setting ([github-app.md](./github-app.md#reviewer-sign-in)). |
| One user only: GitHub refused that user's code, for example because their primary email is unverified. | `debug`: the same line | The user fixes it on GitHub and signs in again. |
| GitHub refused the App's OAuth client id or secret. | `error`: `sign-in refused: GitHub refused the App's OAuth credentials`, with `kind` set to GitHub's error token | Fix `GITHUB_OAUTH_CLIENT_ID` or `GITHUB_OAUTH_CLIENT_SECRET`, then `docker compose up -d`. |
| GitHub did not answer the user read after the code exchange. Home says "GitHub couldn't be reached. Try signing in again in a moment." | `warn`: `sign-in failed: GitHub did not answer the user read` | Try again; check GitHub's status if it persists. |
| GitHub reports a `redirect_uri` mismatch. | | The App's callback URL must be `<PUBLIC_BASE_URL>/api/auth/github/callback` ([github-app.md](./github-app.md#set-the-callback-url-and-sign-in-options)). |

A user who cancels on GitHub's consent page lands on Home with no message; the api logs `sign-in cancelled on GitHub` at `debug`.

## The browser refuses the `__Host-` cookie

**You see:** sign-in never completes when reviewers browse `http://brief.example.com`, with the symptoms of the entry above. It works on `http://localhost`.

**Cause:** every MergeBrief cookie is `__Host-` prefixed and `Secure`. A browser drops such a cookie on plain `http://` for any hostname other than `localhost`, so the sign-in state cookie never reaches the callback, and the session cookie would not either.

**Fix:** terminate TLS at a reverse proxy, set `PUBLIC_BASE_URL=https://brief.example.com`, and run `docker compose up -d` ([compose.md](./compose.md#2-terminate-tls-at-a-reverse-proxy)).

## Every request answers 403 forbidden host

**You see:** every page and every `/api` call answers 403 with `{"error":"forbidden host"}`. Neither log has a line for it: `web` refuses the request before it logs or proxies anything.

**Cause:** the request's `Host` header is not `PUBLIC_BASE_URL`'s hostname, `localhost`, a `*.localhost` name or a bare IP address. Usually `PUBLIC_BASE_URL` still names another domain, or a proxy forwards a host the instance does not know.

**Fix:** set `PUBLIC_BASE_URL` to the origin reviewers browse and run `docker compose up -d`, or have the proxy forward the original `Host` ([compose.md](./compose.md#2-terminate-tls-at-a-reverse-proxy)).

## Writes answer 403 forbidden

**You see:** reads work, but posting a comment, submitting a review or signing out answers 403 with `"code":"forbidden"`. The api logs `warn` `cookie mutation refused: origin is not this instance` with `secFetchSite` and `originPresent`, and its `api.access` line carries `decision: "403-cross-origin"`.

**Cause:** a signed-in browser request that changes state passes when it carries `Sec-Fetch-Site: same-origin`, or an `Origin` equal to `PUBLIC_BASE_URL`'s origin, scheme and port included. This request carried neither. A browser that sends `Sec-Fetch-Site` passes whatever `PUBLIC_BASE_URL` says, so the refusal shows up when that header is missing, because the browser does not send it or a proxy strips it, and `PUBLIC_BASE_URL` is not the exact origin in the address bar. The two log fields tell you which header was missing.

**Fix:** set `PUBLIC_BASE_URL` to the exact origin reviewers browse, for example `https://brief.example.com` rather than `http://` or a different port, and run `docker compose up -d`. Let your proxy pass `Sec-Fetch-Site` and `Origin` through.

## Requests answer 500 after a key change

**You see:** every request that needs GitHub answers 500, and the api logs `token.decrypt.fail` at `error`.

**Cause:** the session key no longer opens the stored GitHub tokens, usually because a `SESSION_KEY_*` variable changed or was removed.

**Fix:** set the key back, or recover without it ([If the session key changed or was lost](./secrets.md#if-the-session-key-changed-or-was-lost)).

## GitHub token refresh fails

**You see:** one user's requests that need GitHub answer 500 or 502, or one user lands signed out, and the api logs `token.refresh.fail` or `token.refresh.unavailable` with that user's `reviewerId`.

| Line | Cause | Fix |
| --- | --- | --- |
| `token.refresh.fail` with `kind: expiration-not-enabled` | **Expire user authorization tokens** is off in the App's settings, so GitHub returned no refresh token. Sessions are kept and the request answers 500. | Turn the setting on ([github-app.md](./github-app.md#reviewer-sign-in)). |
| `token.refresh.fail` with another `kind`, such as `incorrect_client_credentials` | GitHub refused the App's OAuth client id or secret. Sessions are kept and the request answers 500; sign-in fails too. | Fix `GITHUB_OAUTH_CLIENT_ID` or `GITHUB_OAUTH_CLIENT_SECRET` in `.env`, then `docker compose up -d` ([Rotate the OAuth client secret](./secrets.md#rotate-the-oauth-client-secret)). |
| `token.refresh.fail` with `kind: seal-failed` | GitHub rotated the tokens, but the session key could not seal the new pair, so it was not stored and the old refresh token is spent. | Check the session key variables ([Rotate the session key](./secrets.md#rotate-the-session-key)). That user signs in again. |
| `token.refresh.fail` without `kind`: `GitHub refused the grant's refresh token; grant retired` | GitHub refused that user's refresh token: it expired, the user revoked it, or it was already used. Their sessions end and their API tokens are revoked. | Nothing on the instance. The user signs in again and creates new API tokens in `/settings`. |
| `token.refresh.fail` without `kind`: `api token died during refresh` | An API token expired or was revoked while its request was refreshing. | Nothing; the caller needs a live token. |
| `token.refresh.unavailable` | GitHub did not answer the rotation within 10 seconds or answered with an outage, or another request held the same rotation for over 2 seconds. Sessions and tokens are kept and the request answers 502. | Try again. If it repeats, check GitHub's status and the host's route to `github.com`. |

A user's GitHub token expires after eight hours, and the api rotates it with the stored refresh token on the first request that needs GitHub after that.

GitHub accepts each refresh token once. If GitHub rotates but the api never stores the new pair, the grant keeps the spent token, and the reviewer's next rotation ends in the `grant retired` line above. To find out why, look for an earlier line with the same `reviewerId`:

| Earlier line | What happened |
| --- | --- |
| `token.refresh.unavailable` with `refreshTokenPossiblyConsumed: true`, on a request that answered 502 | GitHub may have rotated before the call ran past 10 seconds, failed on the network, or got a 5xx. |
| `token.refresh.fail` with `kind: seal-failed` | GitHub rotated, but the session key could not seal the new pair. Fix the session key first, as in the table above. |
| An `api.access` line with `status: 500`, whose `reqId` also logged `unhandled route error` with a database error in `err` | GitHub rotated, but the api could not write the new pair to the database. On a repo route this line carries `reviewerId` only when the failure came after the repo access check, so match it by time when the field is missing. |
| None, and between the reviewer's last request that reached GitHub and the `grant retired` line the api logged `api listening` with no `api shutting down` just before it | The api process died between GitHub's rotation and the database write, so nothing was saved or logged. |

`docker compose logs api` covers only the current container. After the container was recreated, by an upgrade or by `docker compose up -d` following an `.env` change, read the earlier lines from the stack you ship logs to ([observability.md](./observability.md#wire-your-stack)).

No earlier line can also mean the refresh token expired or was revoked. Apart from `seal-failed`, the instance needs no fix. The reviewer signs in again and creates new API tokens in `/settings`.

## Webhook deliveries answer 401

**You see:** the App's **Advanced** tab lists deliveries answered 401 with `{"error":"invalid signature","code":"invalid-signature"}`. The api logs `warn` `webhook signature verification failed` with `evt: webhook.verify.fail` and the `deliveryId` from that tab. Nothing was written.

**Cause:** the signature over the delivery's exact bytes does not match `GITHUB_WEBHOOK_SECRET` as the api holds it. One of these:

- The App's webhook secret and `.env` differ. The HMAC uses the value exactly as set, so a stray character counts.
- `.env` changed but the api still runs the old value, after `docker compose restart` instead of `docker compose up -d` ([Apply a change](./configuration.md#apply-a-change)).
- The App has no webhook secret, so GitHub sends no signature at all.
- Something in front of the api rewrites the request body.

**Fix:** set one secret on both sides ([Rotate the webhook secret](./secrets.md#rotate-the-webhook-secret)), then redeliver from the **Advanced** tab. Single 401s from unknown senders are internet scanners; a sustained rate after a rotation means one side did not move.

## Other webhook answers

| Status | Meaning | Fix |
| --- | --- | --- |
| 403 `forbidden host` | The webhook URL's host is not one `web` serves. | [Every request answers 403 forbidden host](#every-request-answers-403-forbidden-host). |
| 400 | The delivery was signed but its body did not parse as an event MergeBrief handles. | Nothing was written. |
| 413 | The body is over the 1 MB cap. | Nothing was read past the cap or written. |
| 500 | An unexpected failure; the api logs `webhook.dispatch.fail` at `error`. | Read that line, then redeliver. |
| 502 | An uninstall or removed-repositories event GitHub could not confirm in time. Nothing was purged. | Redeliver. |

GitHub never retries a failed delivery on its own, so the worker asks it to: every 15 minutes it resends up to 20 of what failed in the last three days, waiting 15 minutes, 1 hour, 4 hours, then 12 hours after each attempt and stopping after five. The first resend lands 15 to 30 minutes after the failure. A 400 or 413 is never resent, nor is a revoked authorization, and a push or review stays back once its installation had a later uninstall or removed repositories. You can also redeliver from the App's **Advanced** tab. GitHub also refuses a `localhost` or private webhook URL at registration ([github-app.md](./github-app.md#set-the-webhook)).

## The worker cannot list webhook deliveries

**You see:** the worker logs `warn` `webhook reconcile: GitHub did not list deliveries`, at most once every 15 minutes. The line has a `code`, a `reason`, and GitHub's HTTP `status` when it answered with one. It has no `evt`. The worker keeps running, and no failed delivery is resent while the line repeats.

`GitHub stopped listing deliveries part way` means the first `pages` pages were read. Failed deliveries on those are still resent, unless GitHub is throttling the App (`code` `rate-limited`, or `status` 422). Older ones are not. `left out deliveries it could not read` means a few entries had an unexpected shape: `fields` names what was odd, and only those deliveries are not resent.

**Cause:** the resend pass reads the App's delivery log from GitHub, signed with `GITHUB_APP_ID` and the App's private key, and the read failed. `code` says how:

- `unauthorized`, `forbidden` or `not-found`: GitHub refused the App's credentials. Usually `GITHUB_APP_ID` is mistyped, or the private key belongs to another App.
- `request-failed`: the request did not complete, GitHub answered with another status, or the answer could not be read. `status` and `reason` tell them apart. `GitHub's answer was cut off` means the connection dropped while GitHub was sending a page, three times in a row. A private key that is not a valid PEM also lands here, because the request is never signed.
- `rate-limited`: GitHub throttled the App.

**Fix:** for a credentials code, copy the App id and a current private key from the App's settings into `.env` ([configuration.md](./configuration.md#github-app-and-sign-in)), then run `docker compose up -d`. A single `request-failed` or `rate-limited` line needs nothing: each pass reads the last three days again, so the next one catches up. If it repeats, check the host's route to `api.github.com`.

## No brief appears

Open the pull request in MergeBrief: the brief page says where the push stands.

| The brief page says | Cause | Fix |
| --- | --- | --- |
| "No brief for this pull request yet" and "The next push (or a submitted review) is briefed as usual in a repository where the App is installed." | No job was queued. The worker is down, the account is not listed, or the delivery never arrived. | Check `docker compose ps -a` for a worker at `Exited (0)` ([A service exits with code 0](#a-service-exits-with-code-0)). If the api logs `webhook: ignored a delivery from an account this instance does not list`, add the account on the Settings page ([Add or remove an account whose installations count](../use/reviewing.md#add-or-remove-an-account-whose-installations-count)), which needs no restart. Otherwise check **Recent Deliveries** on the App's **Advanced** tab. Then push again, or redeliver. |
| "Brief available on demand" | The author is not on the repository's team, so the first brief waits for someone with push access. | That person clicks **Generate brief**. Later pushes generate as usual ([Who triggers a brief](./github-app.md#who-triggers-a-brief)). |
| "No brief for this push yet", with a "Waiting on" or "Needs a change first" list | A [trigger condition](../repo-config/trigger-conditions.md) holds the push, such as a draft under `readyForReview`. The worker logs `generation.hold` with the condition `kinds`. | It generates by itself once every condition passes. To generate now, click **Generate brief**. |
| "Can't check CI until this installation accepts MergeBrief's Checks and Commit statuses permissions", or the same for a bot | A `bots` or `ci` condition needs a permission the installation has not accepted. | Set the permissions and accept them on each installation ([github-app.md](./github-app.md#update-an-app-you-registered-earlier)), then push or click **Generate brief**. |
| "Holding briefly in case more commits land." | The debounce: about 60 seconds after a push, 10 after a pull request is opened ready for review, or 60 where a label can [leave it out](../repo-config/trigger-conditions.md#leave-some-pull-requests-out) or its CI or review bot is not done. | Wait. |
| "Other briefs are generating. This one starts when a slot frees up." | Every worker slot is busy. | Wait, or add slots ([Add worker capacity](./data-and-scaling.md#add-worker-capacity)). |
| "Daily generation cap reached." | The instance hit its daily cap. The worker logs `spend.cap.trip`. | Raise the cap, or wait for the reset at 00:00 UTC and push again ([spend-cap.md](./spend-cap.md)). |
| "Too few runs were left to brief this pull request." or "This pull request is too large for this instance's daily cap." | A pull request briefed in parts needs more runs than the day has left, or than the cap allows at all. | Wait for the reset, or raise the cap ([Large pull requests](./spend-cap.md#large-pull-requests)). |
| "Generation for this push stopped: its queued job used every attempt." | The job's retries ran out. The worker logs `job.retries.exhausted`. | Read the worker's earlier `job.fail` lines for that push to find the cause, fix it, then push again or regenerate. |
| "Brief generation failed" | The run failed. | [A brief failed](#a-brief-failed). |

## A brief failed

**You see:** the brief page shows "Brief generation failed" with a reason, a count such as "2 attempts so far.", and often a **Regenerate brief** button for anyone with push access. On GitHub, the Entry comment reads "No brief for `<sha>`: generation failed." and links to the push in MergeBrief.

Every failure also logs `job.fail` in the worker, with the message `generate: permanent failure` or `generate: failed (...)`. A failure at the model provider adds `provider.error` with `provider` and `kind` ([Provider error kinds](./observability.md#provider-error-kinds)). Find the reason the page shows:

| The page says | Cause | Fix |
| --- | --- | --- |
| "The model provider rejected the configured credentials." | The provider refused the key its Connection holds (401 or 403): `provider.error` with `kind: auth`, and the Connection is marked `failing`. | Make the key valid again in the provider's console, or save a new one ([Replace or remove the provider key](./secrets.md#replace-or-remove-the-provider-key)), then **Regenerate brief**. A new value in `.env` is not read. |
| "Generator configuration is invalid: the anthropic Connection ..." (or another provider's name) | The provider has no key the worker can use: none was in the environment at the worker's first start, an Operator removed it, `generator.baseUrl` names another host than the key was sealed for, or the settings key changed. The sentence says which. | [Where the provider key lives](./secrets.md#where-the-provider-key-lives) covers each case; saving the key again clears the first three ([Replace or remove the provider key](./secrets.md#replace-or-remove-the-provider-key)). |
| "The model provider's rate limit was hit." | The provider went on answering 429 for five minutes in each attempt of the job, while the worker lowered how many calls it keeps open and sent the refused ones again: a `worker: the model provider's rate limit was hit` line per wait, then `provider.error` with `kind: provider-transient`. Another app on the same key, or a pull request larger than the plan's tokens per minute, does that. | **Regenerate brief** later. If it repeats, lower the slot count or **Detail calls at once** ([Tune how a brief runs](./generators.md#tune-how-a-brief-runs)), or raise the provider's limit ([Worker slots](./generators.md#worker-slots)). |
| "The model provider timed out before finishing." | The provider answered 408 (`kind: provider-transient`), or the call ran past its time limit (`kind: timeout`). | **Regenerate brief**. |
| "The model provider could not be reached." | The provider answered 5xx, or the connection failed, through every retry: `kind: provider-transient`. | Check the provider's status and the host's outbound route to it, then **Regenerate brief**. |
| "The model declined to summarize this pull request." | The model refused. | Nothing on the instance changes this push: a rerun refuses the same way, so no button is offered. The next push is briefed as usual. |
| "The model provider refused the request because the account reached a spend limit: ..." | `provider.error` with `kind: provider-spend-limit`. | Raise the limit on the provider's billing page, or wait for it to reset, then **Regenerate brief**. |
| "The model returned output that could not be read as a brief." | The answer failed the brief's schema after salvage and one feedback retry. The raw answer is saved in the worker ([Read a failed generation's raw output](./observability.md#read-a-failed-generations-raw-output)). | **Regenerate brief**. If it repeats, use a stronger `model:` ([generators.md](./generators.md#brief-text-runs-long-on-a-weaker-model)). |
| "Generation stopped: the output contained a value this instance treats as secret. Your operator has been told." | The model's output held the value of one of the worker's secret variables, so nothing was stored. The `job.fail` line reads `generation output contained the value of <VARIABLE> at <field>`, naming the variable, never the value. | Find where the value came from: the pull request, its description or a linked ticket. If it is there, it is exposed: rotate that secret ([secrets.md](./secrets.md)). A rerun of this push fails the same way. |
| "The brief ran past the model's output length limit and was cut off before it finished. ..." | The answer reached the model's output token cap. The raw answer is saved, as for unreadable output. | A rerun is cut the same way, so no button is offered. The next push is briefed as usual. If it repeats across pull requests, try another **Model** ([Switch the model](./generators.md#switch-the-model)). |
| "Generator configuration is invalid: ..." | The run's generator could not be built: its provider has no Connection whose key opens, or a setting of it is wrong. The text after the colon names the problem. | Save the provider's key on the Instance tab's **Connections** sub-tab, or fix the setting the text names on the **Generation** sub-tab ([Where each setting lives](./configuration.md#where-each-setting-lives)). A key that only the config file holds, such as `baseUrl` or `command`, is fixed in the `generator:` block, then `docker compose restart worker`. Then **Regenerate brief** ([generators.md](./generators.md#switch-the-provider)). |
| "GitHub denied access to this repository's content." | GitHub refused the content read: the App lacks **Contents: Read**, the repository left the installation, or, for a pasted pull request, the reviewer or the URL fallback token cannot read it. | Grant the permission and accept it on the installation ([github-app.md](./github-app.md#permissions-least-privilege-exactly-these)), or add the repository back, then **Regenerate brief**. |
| "The diff is too large to summarize. MergeBrief briefs a pull request only when it changes up to 3,000 files and GitHub serves its whole diff." | The pull request changes more than 3,000 files, or GitHub served its diff short. Past GitHub's diff limit the worker reads the compare API and accepts it only when it holds every changed file. | Split the pull request. |
| "GitHub was unavailable while reading the pull request." | GitHub answered with an outage or a rate limit through every retry. | Check GitHub's status, then **Regenerate brief**. |
| "The brief stopped after using all its attempts for this push and will not try again on its own." | Retries ran out. The worker logs `job.retries.exhausted`. | Read the earlier `job.fail` lines for that push to find the cause. Then **Regenerate brief**, or a new push, a submitted review or a review request queues a new run. |
| "Generation failed: ..." | A failure with no named class; the text after the colon is the detail. | Read the matching `job.fail` line, then **Regenerate brief**. If it repeats, report it with that line. |
| "No failure detail was recorded." | The run recorded no reason. | Read the worker's `job.fail` lines for that push. |

A failure that needs the operator first, such as credentials or configuration, adds a line under the reason saying so, for example "An operator needs to update this instance's model provider credentials before a rerun can succeed."

## The stored generator setting cannot be read

**You see:** the worker starts and syncs as usual, but every brief fails. The worker logs `run settings: the stored provider, model and effort do not parse, so every run is refused until the provider is chosen again` at `error`, with `key: generator` and never the value, and each failed run's `job.fail` line carries `invalid generator configuration: generator: the stored provider, model and effort do not parse, so no run starts; choose the provider again in Instance settings`. The brief page shows "Generator configuration is invalid:" and then that text from `generator:` on.

**Cause:** the database row that holds the provider, model and effort does not parse, so the worker has no provider to run. It does not fall back to the default provider. Entry comments, Connection checks and the nightly sweeps need no provider, so they keep running.

**Fix:** on **Settings**, **Instance**, **Generation**, choose the provider and model again and save. A save writes a new row over the one that does not parse, even when it names the default provider. The next run reads it; then **Regenerate brief** on the briefs that failed.

## The stored provider or model cannot run

**You see:** the worker starts and syncs as usual, but every brief fails with "Generator configuration is invalid: ...". At each start the worker logs a line starting `worker composition: invalid generator configuration` at `error`, naming the problem and ending `the worker starts, and every generation fails until an Operator saves a provider and model that run here`.

**Cause:** the provider and model saved in Instance settings cannot run on this worker: a CLI provider the shipped image does not hold ([generators.md](./generators.md#subscription-cli-providers)), a model the provider's boot check does not know, or a provider saved with no model it needs. The worker stays up, because Settings takes another provider only once a running worker has checked its key. Entry comments, Connection checks and the nightly sweeps need no provider, so they keep running. A boot check that could not reach the provider exits 1 instead ([A service keeps restarting](#a-service-keeps-restarting)).

**Fix:** on **Settings**, **Instance**, **Generation**, choose a provider and model that run here and save. For a provider with no key yet, save its key on **Connections** first and wait for **Connected**. The next run reads the save, with no restart; then **Regenerate brief** on the briefs that failed. A key that only the config file holds, such as `baseUrl` or `command`, is fixed in the `generator:` block, then `docker compose restart worker`.

## No Entry comment appears

**You see:** the brief opens in MergeBrief, but the pull request has no comment from the App. The worker logs `warn` `generate: entry comment post failed (job unaffected)`, naming status 403 and `Pull requests: write`.

**Cause:** the App lacks **Pull requests: Read & write**, or GitHub is still waiting for the installation to accept that permission. The generation itself succeeds, so nothing in the UI reports this.

**Fix:** set the permission ([github-app.md](./github-app.md#permissions-least-privilege-exactly-these)), then accept the pending request on the installation's settings page on GitHub. Changing the App's settings alone does not reach an existing installation. Then push a commit to the pull request: the comment is not posted retroactively.

## The brief shows warnings

- **An amber warnings block under the header:** salvage, the feedback retry or a served-model mismatch fired. The brief is still valid ([generators.md](./generators.md#when-something-degrades)).
- **"Some brief text is longer than the length guidance":** the model overran the length caps. A stronger **Model** fixes it; no other setting does ([generators.md](./generators.md#brief-text-runs-long-on-a-weaker-model)).
- **The ticket card says unread:** the card names one of five codes ([trackers.md](./trackers.md#when-the-ticket-is-unread)). The brief is produced from the diff either way.
- **"The change since the previous brief was too large to compare" or "The change since your last review was too large to compare":** the push changed more than 300 files, GitHub would not serve the diff, its changed lines reached `generator.hugeSpanRatio`, or it exceeds one call's limits. The brief itself is complete ([generators.md](./generators.md#the-300-file-span-limit)).

## GitHub refused the URL fallback token

**You see:** the GitHub row on the Connections page reads **Token refused** or **Failing**, and the worker logs `connection.check` with `connectionType` `github` and `outcome` `rejected`. The token's owner gets 404 `not-found` when they paste a private pull request the App is not installed on, the same answer as a pull request that does not exist.

**Cause:** GitHub answered the token's `GET /user` with 401, a 403 that is not a rate limit, or 404, at a check: the one after a save or the first start, or one a refused paste or URL pull request read asked for. The token is revoked, expired, or not a user token. The row's stored reason names the kind, such as `GitHub refused the token (unauthorized)`, and never the token.

**Fix:** make a new fine-grained token on your own GitHub account, with Contents and Pull requests read, and save it on the row ([Replace the URL fallback token](./secrets.md#replace-the-url-fallback-token)).

Related lines:

| Line | Meaning | Fix |
| --- | --- | --- |
| `connection.check`, `outcome` `unreachable` | GitHub did not answer the check after five tries. A new token is rejected. A token in use stays as it is; while its owner is unknown it reads **Checking**, serves nobody, and the next request or URL job that would use it asks for the check again. | Check the worker's route to `api.github.com`. Save a new token again; a token in use needs nothing more. |
| `info` `URL fallback token serves its owner only`, with `ownerId` | The check passed. `ownerId` is the one GitHub user id the token serves. | If that is not your id ([find yours](./security-model.md#who-can-sign-in)), the token was made on another account, such as a bot. Make it on your own. |
| `warn` `GitHub refused the URL fallback token: an Operator replaces it on the github Connection` | The token stopped working after its check. A paste, or a read for a URL pull request, fell back to the reviewer's own denial, and the token's check is asked for again: a refusal there marks the row **Failing**. | Replace the token as above. |
| `warn` `asking for the URL fallback token's check failed` | The api or the worker could not queue the token's check, such as on a database error. | Check the process's database connection; a later request or job asks again. |
| `warn` `the URL fallback token does not open under the settings key, so it serves nobody`, with `keyRef` | The api or the worker lacks the settings key the token was sealed under. | Set that key in the process's environment, as the other process has it. |
| `MERGEBRIEF_URL_FALLBACK_TOKEN is still set and no longer read` | The worker sealed the variable on an earlier start. | Remove it from `.env`, then `docker compose up -d`. |
| `MERGEBRIEF_URL_BOX_TOKEN is no longer read: rename it to MERGEBRIEF_URL_FALLBACK_TOKEN.` | The variable's old name. | Rename it in `.env`, then `docker compose up -d` ([upgrade.md](./upgrade.md#renamed-and-removed-variables)). |

## A tracker refused its credential

**You see:** after a Notion or Jira credential is saved, the worker logs `connection.check` with `connectionType` `notion` or `jira`, `connectionId` and an `outcome`.

| `outcome` | Line | Fix |
| --- | --- | --- |
| `rejected`, at `warn` | `a Connection's key did not pass its check`. A new credential is deleted and the one it replaced stays in use; a credential in use is marked `failing`. The row's stored reason says which: Notion refused the token, Jira refused the email and API token, or no Jira site answers at the saved site. | Save a working credential ([Rotate a tracker credential](./secrets.md#rotate-a-tracker-credential)). For Jira, check the site label and that the token belongs to that email. |
| `passed`, at `warn` | `the Jira API token can do more than read issues: ...` The token is in use. | Create a token whose only scope is `read:jira-work` ([trackers.md](./trackers.md#2-create-an-api-token-with-one-scope)) and save it the same way. |
| `unreachable`, at `warn` | `a Connection's provider could not be reached` after five tries. A credential in use stays as it is; a new one is rejected. | Check the worker's route to `api.notion.com`, or to the site and `api.atlassian.com`, then save again. |
| `unopened`, at `warn` | `a Connection's secret does not open here, so it was not checked`, with `reason` and `marked`. The worker could not open the credential in use, so it asked Notion or Atlassian nothing; `marked: true` means the row is now `failing` with that reason. | Set the settings key the credential was sealed under again, or save the credential again ([If the settings key changed or was lost](./secrets.md#if-the-settings-key-changed-or-was-lost)). |

No warning does not prove a Jira token is scoped right: the check answers only what Atlassian reports.

The worker logs `warn` `asking for the notion Connection's check failed; a later job asks again` (or `jira`), with `connectionType`, when Notion or Atlassian refused the credential during a run, or a `failing` row opened again, and the worker could not queue its check, such as on a database error. Check the worker's database connection; the next job that meets the same case asks again.

## An audit row is missing

**You see:** the api logs `error` `audit emit failed after a completed action` with `evt: audit.fail`, the `operation` and an `err`.

**Cause:** the action completed, and may already have reached GitHub, but writing its audit row failed, almost always a database error the `err` names. The caller got its normal answer. The row is never written later, so the audit log lacks that action; the `api.access` line with the same `reqId` still records the request.

**Fix:** read the `err`. A connection or pool error points to [Postgres refuses connections](#postgres-refuses-connections); a full disk or a read-only database needs the database fixed. A repeating line means every audited action is going unrecorded until the database is healthy.

## A brief failed its write check

**You see:** the worker logs `warn` `generate: artifact failed its write check, written as generated` with `evt: artifact.check.fail`, the artifact `kind` (`brief`, `delta` or `revision-narrative`), `issueCount` and `firstPath`.

**Cause:** before storing a brief, delta brief or revision narrative, the worker checks its shape. This one did not pass, and was stored as the model wrote it. `firstPath` names the first field that failed; the line never carries body content.

**Fix:** a single line needs nothing. If it repeats, collect the `kind` and `firstPath` values and report them; a different **Model** may stop it ([generators.md](./generators.md#switch-the-model)).

## The update check fails

**You see:** no version notice, `/api/version` carries no fresh `checkedAt`, and the api logs `update.check.fail` at `info` once after boot, then at `debug`.

**Cause:** the host cannot reach github.com, or the release file it fetched is malformed.

**Fix:** allow the api outbound HTTPS to github.com and release-assets.githubusercontent.com, where the release file redirects, or point `updateCheck.url` at a mirror ([Turn off or mirror the update check](./upgrade.md#turn-off-or-mirror-the-update-check)).
