# Data, retention and scaling

Pull requests and audit rows stay until you set a retention window, and capacity is a dial in `.env`. Run every command in the folder that holds `docker-compose.yml` and `.env`. The `psql` commands use the bundled database; on an external one, run the same SQL the [external way](./backup-restore.md#run-sql-on-an-external-database).

| To | Set or run | Section |
| --- | --- | --- |
| Erase closed pull requests after a window | The `pull-request-retention` Instance setting | [Prune closed pull requests](#prune-closed-pull-requests) |
| Erase old audit rows | The `audit-retention` Instance setting | [Prune the audit log](#prune-the-audit-log) |
| Read the audit log | `psql` on `audit_log` | [Query the audit log](#query-the-audit-log) |
| Find the largest tables | `psql` on `pg_class` | [See what uses disk](#see-what-uses-disk) |
| Run more generations at once | `WORKER_CONCURRENCY`, `WORKER_COUNT` | [Add worker capacity](#add-worker-capacity) |
| Run more than one api | `API_COUNT` | [Run more than one api](#run-more-than-one-api) |
| Stay under Postgres's connection limit | `DATABASE_POOL_MAX` | [Size the connection budget](#size-the-connection-budget) |

## Prune closed pull requests

The `pull-request-retention` Instance setting makes the worker's daily sweep erase every pull request closed or merged longer ago than that many days, with its briefs and every reviewer's session, drafts and decisions on it. Without it nothing prunes them: closing or merging a pull request records the close time and nothing else, and briefs and their sidecars accumulate per pull request revision.

> [!WARNING]
> The first sweep after you set a window erases every pull request already past it, however long ago it closed, across every installation and every pasted pull request. Only a backup brings them back. Take one first ([Back up and restore](./backup-restore.md)).

On a new instance, `retention.pullRequestDays` in `mergebrief.config.yaml` sets the first window: the first start of `api` or `worker` copies it into the database, and no service reads the line again ([`retention`, `audit`](./configuration.md#retention-audit)). After that first start, an Operator changes the window on the Instance tab of Settings, on **Data**, under **Retention** ([Change how long data is kept](../use/reviewing.md#change-how-long-data-is-kept)), or from a browser session with `PUT /api/instance-settings/pull-request-retention`, whole days from 1 to 36,500, or `null` to keep every row. A shorter window, or a window where there was none, asks the Operator to type the window back, then for the host passphrase when one is set. The save deletes nothing and needs no restart: the next sweep reads the new window at its start and deletes what falls outside it.

**Check:** the stored window, in days, or `null` for keep forever:

```sh
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "
  select key, value from instance_setting where key like '\''%-retention'\'';"'
```

The sweep runs daily at 03:47 UTC; once it has deleted something, `docker compose logs worker | grep sweep-pull-requests` shows `sweep-pull-requests: deleted N pull requests past retention` ([When each sweep runs](#when-each-sweep-runs)). A stored window that does not parse reads as keep forever: the sweep deletes nothing and logs the setting's key.

The window counts from the close on GitHub, not from the brief. A reopened pull request leaves the window. A pasted pull request that closed before the window is briefed, then erased by the next sweep. Each sweep writes one audit row per installation or owner, per batch of 500, with the count.

## Prune the audit log

The `audit-retention` Instance setting works the same way, from 30 to 36,500 days and longer than your longest-open pull request, since audit has to outlive a review session. On a new instance, `retention.auditDays` sets the first window; after that, an Operator changes it on the same **Data** sub-tab or with `PUT /api/instance-settings/audit-retention`. A window under 30 days or over 36,500 is refused when saved, and a stored one outside those bounds reads as keep forever when the sweep reads it. The save deletes nothing: the sweep runs daily at 03:17 UTC, reads its window at its start, and logs `sweep-audit: erased N audit rows past retention` when it deletes something. The same check query above shows the stored window.

With no window, the audit log is append-only and the daily sweep keeps every row. Nothing on the web tier can trigger the sweep; it runs only inside the worker.

## Query the audit log

There is no in-app reader: query the `audit_log` table. The last 50 writes that reached GitHub:

```sh
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "
  select occurred_at, operation, outcome, channel, client
  from audit_log
  where classification = '\''external-write'\''
  order by occurred_at desc limit 50;"'
```

Every action a credential takes is recorded, and so is every refusal of one. Reads are not: they already produce an `api.access` line, so the log answers what was done, never what was seen. A row holds ids, tokens and numbers, never a request body or free text. Its `operation` is the same id the API's operation manifest lists, and a row joins its request's log line on `request_id`.

Before you write your own query:

- **A row is filed under the installation the request acted in:** the one holding the pull request it named, else the repository. A pull request added by URL files with a null installation and `source = url`, even in a repository an installation holds. So does a request that names no repository, such as creating or revoking a token, and one whose repository sits in no installation the reviewer reaches.
- **A refusal that never resolved a credential is not in this table.** An unknown cookie, a revoked API token or an expired session has no actor to record. Those refusals are `api.access` lines with a 401.
- **Two rows name a repository rather than a pull request:** `upload-attachment` and `purge-attachments`, the App's only pushes ([attachments.md](./attachments.md)), carry `target_type = repository` and the repository's id.

`audit.privateWrites: false` in `mergebrief.config.yaml` stops `api` recording writes that stay inside the instance; writes that reach GitHub, every denial and every Instance settings save, refused ones included, are recorded either way. Restart `api` after changing it.

### Erase one person's audit rows

> [!WARNING]
> This deletes the rows for good. Replace `12345` with the person's GitHub user id ([find it](./security-model.md#who-can-sign-in)).

```sh
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "delete from audit_log where actor_id = 12345;"'
```

## See what uses disk

`brief` and `delta` hold the generated JSON, so they are usually the largest tables:

```sh
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "
  select relname, pg_size_pretty(pg_total_relation_size(c.oid)) as size
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = '\''public'\'' and c.relkind = '\''r'\''
  order by pg_total_relation_size(c.oid) desc limit 10;"'
```

## Add worker capacity

Concurrent generations are `WORKER_COUNT` times the sum of `WORKER_CONCURRENCY` and `WORKER_LARGE_CONCURRENCY`, nine by default. Prefer more slots in one worker; a second worker buys restart isolation, not throughput slots could not give you ([Worker slots](./generators.md#worker-slots)).

1. **Check the connection budget** before you add anything ([Size the connection budget](#size-the-connection-budget)).
2. **Set the dial in `.env`**, for example sixteen slots in one worker:

   ```dotenv
   WORKER_CONCURRENCY=16
   ```

   or two workers:

   ```dotenv
   WORKER_COUNT=2
   ```

3. **Apply it:**

   ```sh
   docker compose up -d --wait
   ```

**Check:**

```sh
docker compose ps worker
docker compose logs worker | grep 'listening for generate jobs'
```

`ps` lists one `worker` container per `WORKER_COUNT`. Each worker's start line names its slots, such as `slots 16 + 1 large`. `docker compose up --scale worker=N` overrides `WORKER_COUNT` for that run only.

Several workers share one queue safely: no two take the same job, and each scheduled sweep still runs once per tick. When a newer push lands while a job runs, the two can overlap for about 20 seconds before the older one stands down; that costs spend, never correctness, and the daily cap stays exact. A run briefing a large pull request in parts does not stand down once it has grouped the changes and started on the parts: it finishes the brief for its own head ([How MergeBrief works](../architecture.md#when-a-brief-is-generated)).

## Run more than one api

```dotenv
API_COUNT=2
```

```sh
docker compose up -d --wait
```

**Check:** `docker compose ps api` lists two containers, both `healthy`.

Every replica serves every request: sessions, the audit log and the job queue live in Postgres; sign-in state rides the request; a GitHub token refresh is serialized on its row; boot migrations take the advisory lock. The api publishes no host port, so nothing else in the compose file changes. What stays per replica:

- **Short caches**, such as a pull request's conversation for 60 seconds. A write evicts only the cache of the replica it landed on, so a comment a reviewer just posted can be missing from a read on another replica for up to a minute. A load balancer that keeps a session on one replica removes that.
- **The attachment upload quota** is counted per replica, so two replicas let one reviewer attach up to twice the limit per window.
- **The update check:** each replica fetches `version.json` on its own schedule, so N replicas make N fetches an hour, log N `update.available` lines per release, and can answer `GET /api/version` differently for up to an hour after a release.
- **Memory:** size each api container for its diff caches on top of its baseline, up to 128 MiB of diffs under 1 MB each plus up to 256 MiB of larger ones (64 MiB at most each, four per viewer, kept 10 minutes), for the Inbox's lists of open pull requests, up to 128 MiB, and for resized images, up to 32 MiB.

`web` reaches the replicas through Docker's DNS, which spreads new connections unevenly and keeps sending to a replica that is stuck but still accepts connections. For an even spread and health-aware routing, put a load balancer in front of the apis and point `MERGEBRIEF_API_ORIGIN` at it. `web` is stateless too and scales the same way behind your proxy.

## Size the connection budget

Each api replica opens a pool of up to `DATABASE_POOL_MAX` connections, default 10. Each worker opens two such pools, its store and its job queue, plus a third for the large pool's job queue at `WORKER_LARGE_CONCURRENCY` + 2 and a fourth of 2 for the slot that checks saved keys. The total must stay under Postgres's `max_connections`:

```text
API_COUNT x DATABASE_POOL_MAX + WORKER_COUNT x (2 x DATABASE_POOL_MAX + WORKER_LARGE_CONCURRENCY + 4)
```

With the defaults that is `1 x 10 + 1 x (2 x 10 + 1 + 4) = 35`. The bundled Postgres allows 100, so four workers at the defaults (`10 + 4 x 25 = 110`) already exceed it. Leave room for migrations, `psql` and backups, and on a managed database for the provider's reserved connections.

**Check** what the server allows and what is open now:

```sh
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "show max_connections" -c "select count(*) from pg_stat_activity"'
```

An api keeps up to 3 unused connections open for 3 minutes, and closes the rest after 10 seconds, as a worker does with all of its own. So a count taken after a burst of requests can be higher than the work in progress.

To fit, lower `DATABASE_POOL_MAX` in `.env` (at least 2: a job queue holds one connection for its listener and needs another to claim jobs), or raise the bundled Postgres's limit in `docker-compose.override.yml`:

```yaml
services:
  postgres:
    command: ["postgres", "-c", "max_connections=200"]
```

Then run `docker compose up -d --wait`. On a managed database, the provider sets the limit: when it is under the total above, set `DATABASE_POOL_MAX=3`, which needs 14 connections with one `api` and one `worker`, at any `WORKER_CONCURRENCY`. With the default of 10, one slot may have stayed under a small limit that eight slots reach. A pool that cannot get a connection waits up to 10 seconds, then the request or job fails ([Postgres refuses connections](./troubleshooting.md#postgres-refuses-connections)). A worker whose pool is smaller than `WORKER_CONCURRENCY` logs a `maxPoolSize` warning at start and still fills its slots: a brief holds a connection only while it reads or writes a row.

The api's pool and the worker's store pool run `set jit = off` first on every connection they open, whatever the server's setting or `options` in `DATABASE_URL` say. Without it, Postgres spends longer compiling the Inbox queries of a large instance than running them.

## What else is deleted, and when

- **Uninstalling the App or removing a repository from an installation** purges that installation's or repository's pull requests and briefs at once.
- **A repository admin can delete one pull request's briefs** from Home, and **a reviewer can delete a pull request they pasted**. Either takes the same set as the retention sweep, and the purge's audit row names who asked.
- **Reviewer text** sits unencrypted in the database, so a database copy can read it. A draft comment's body is stored from the moment it is drafted and kept after it is posted. A reviewer can delete a comment they have not posted, but a push copies unposted comments into the new head's session, and deleting the copy leaves the earlier session's row. A review preview holds the review's text and comments; the reviewer's next preview replaces it, and one that was sent stays. The note on a saved change stays until the reviewer removes it. A risk's dismissal reason or note goes with its brief or pull request, as previews and saved changes do, and reopening the risk deletes it from that session. Without a `pull-request-retention` window, all of it stays.
- **Sign-in credentials prune themselves.** Every hour the worker deletes expired sessions, then each stored GitHub token no session and no live API token still uses, and asks GitHub to revoke it. Those revokes are best-effort and stop after 30 seconds per sweep; a token the sweep does not reach stays valid at GitHub until it expires, and the worker logs how many it skipped. A revoked or expired API token stays listed in settings as revoked for 30 days, then the same sweep deletes it. Signing out and revoking the App on github.com delete at once.
- **Saved parts of large briefs.** A pull request briefed in parts stores each finished part with the provider and model that wrote it, so a retry resumes on that model instead of paying again. The brief's write deletes them. Parts no run came back for, such as a superseded, capped or failed run's, go once the newest part is over a week old, unless a run still holds that head.
- **Webhook signatures.** The api records the signature of each processed pull request, review, check run and status delivery, to skip a repeat within 72 hours. Older records are deleted every hour.
- **Raw output of failed generations.** Each worker deletes its own saved files once they are seven days old ([Read a failed generation's raw output](./observability.md#read-a-failed-generations-raw-output)).

## When each sweep runs

The worker runs every sweep itself, on a fixed schedule in UTC. With several workers, each scheduled sweep still runs once per tick. A sweep waits while briefs are queued ahead of it, and a machine that slept through several ticks runs each sweep once or twice when it wakes, not once per missed tick. No setting moves the schedule. A sweep logs at `info` only when it deleted something, so no line means nothing was due:

| Sweep | Runs (UTC) | Deletes | Its line |
| --- | --- | --- | --- |
| `sweep-sessions` | Hourly at :41 | Expired sessions, unused GitHub tokens, API tokens 30 days past revoke or expiry | `sweep-sessions: N expired sessions and N tokens deleted, N grants orphaned` |
| `sweep-webhook-deliveries` | Hourly at :23 | Delivery signatures older than 72 hours | `sweep-webhook-deliveries: deleted N webhook deliveries past the dedup window` |
| `sweep-connections` | Hourly at :53 | Keys and tokens of Connections replaced or removed over 24 hours ago | `sweep-connections: deleted N retired Connections past their 24 hours` |
| `sweep-audit` | Daily at 03:17 | Audit rows past the `audit-retention` setting; nothing when it keeps forever | `sweep-audit: erased N audit rows past retention` |
| `sweep-pull-requests` | Daily at 03:47 | Pull requests closed past the `pull-request-retention` setting; nothing when it keeps forever | `sweep-pull-requests: deleted N pull requests past retention` |
| `sweep-generation-parts` | Daily at 04:29 | Saved parts of large briefs whose newest part is over a week old | `sweep-generation-parts: deleted N stored parts of idle spans` |
| Failure dumps | At each worker's start, then every 24 hours | That worker's raw-output files older than seven days | `failure dump sweep: deleted N failure dumps older than 7 days` |

**Check** that a sweep ran, for example the pull request one:

```sh
docker compose logs worker | grep sweep-pull-requests
```
