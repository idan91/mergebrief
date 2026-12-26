# Upgrade and roll back

An upgrade replaces `docker-compose.yml` with the new release's file, pulls that release's image and recreates `api`, `web` and `worker`. The new `api` applies the release's database migrations before it listens, so there is no separate migrate step unless your database role cannot change the schema.

The commands below move an instance from 1.4.0 to 1.6.0. Replace `v1.6.0` with the release you are moving to; its GitHub Release page prints the same commands with its tag filled in. Run every command in the folder that holds `docker-compose.yml` and `.env` ([What the host holds](./compose.md#what-the-host-holds)).

Pick the path for your database: [bundled](#upgrade-on-the-bundled-database), [external](#upgrade-on-an-external-database), or [a restricted role](#upgrade-with-a-restricted-database-role) under `MERGEBRIEF_AUTO_MIGRATE=false`. To go back, see [Roll back](#roll-back).

## Before you upgrade

1. **Read the notes of every release between yours and the target**, not only the newest ([Check the version you run](#check-the-version-you-run)). Each GitHub Release body opens with the upgrade commands for that release.
2. **Check whether any release in the gap is breaking.** The notice says an extra step is needed. From a terminal signed in to the instance, `mergebrief auth status --json | jq .server.breaking` prints `true` when a release in the gap is breaking and `false` when none is; `null` means the instance is up to date or its [update check](#turn-off-or-mirror-the-update-check) has not answered. A breaking release's notes list extra steps; do them in order, on top of the upgrade ([Breaking releases](#breaking-releases)).
3. **Skim [`docs/api-changelog.md`](../api-changelog.md)** if anything scripts against `/api/*` or the log's `evt` names.
4. **Check `mergebrief.config.yaml` against the new release.** Config is never migrated for you, and an unknown key refuses boot ([configuration.md](./configuration.md#instance-config-mergebriefconfigyaml)).

### Protect reviews during the change

Block review submission to older API processes before starting a rolling upgrade. Drain in-flight requests and check GitHub for any unresolved delivery. Upgrade every writer, including the rollback release, before enabling review dispatch. A compatible writer must preserve private plans on first write, refuse single-step submissions and keep drafts and claims locked for an unresolved attempt even after its lease expires. A successful database migration alone does not establish compatibility.

Leave `MERGEBRIEF_REVIEW_DISPATCH` unset on the API until you have rehearsed these checks on both releases against a restored copy. Preview remains available with dispatch off. Only set it to `true` on a verified deployment. Upgrade the CLI and reload old browser tabs to use preview and confirmation.

## Roll out Combined in stages

Keep generation, saved display and review dispatch off during a compatibility rehearsal. Use a restored database and isolated services with stub destinations. Record the build and client versions, original revision IDs, private choices, pending attempts and confirmed GitHub IDs before starting.

1. **Expand the schema.** Start the API first, the worker first and both together on separate restored copies. Check migrations and check-only startup. Existing Briefs and queued ordinary work must survive. No old Brief gains a fabricated answer or sharing choice.
2. **Establish the rollback release.** Verify that every supported writer protects plans, held work and uncertain deliveries. Exercise both client directions with the two adjacent APIs, including an old browser tab and CLI. Exercise both workers against a queued job and both APIs against the same database. Keep incompatible workers drained. A worker that cannot handle a Combined job must never turn it into ordinary generation.
3. **Test private work.** Save independent choices, change one in another tab, reject a stale clear and reopen after a push. Confirm another account cannot read those choices. Block `PUT` and `DELETE` on `/api/repos/:repoId/pulls/:prNumber/session/plans/:id` at ingress if plan mutations must stop. Cover every API entry point and keep authorized reads available. This is an ingress control, separate from the display setting.
4. **Test delivery.** Confirm the legacy single-step request fails. Preview with counts off, opt in on another review, then reopen with sharing off. Compare the outbound payload with the preview. Simulate a lost response and restart after lease expiry. Require one confirmed review or one protected attempt. Confirm original history after a push. Keep dispatch disabled if an older writer can release a claim or delete a reserved draft.
5. **Rehearse reversal.** Disable new requests, drain jobs, stop dispatch and keep the expanded schema. Roll back to the guarded release, then upgrade again. Compare the same IDs and states. If that release fails a guard, stay on the compatible build and isolate the affected operation. Review [backup and restore](./backup-restore.md) before any older downgrade. Restoring a backup loses later writes.
6. **Enable separately.** Begin with authorized saved reads for a limited cohort. Test revocation and incomplete evidence. Require real phone, keyboard and screen-reader checks and independent reviewer checks of the explanation's conclusions. Require separate approval for real GitHub delivery and for any provider spend. Follow [high-level explanation limits](./spend-cap.md#high-level-explanations) before permitting a request. Never enable automatic updates.

Stop expansion on stale evidence, misleading conclusions, private data exposure, duplicate sends, unexpected charges or lost work. Keep ordinary review and safe history available. Preserve outstanding attempts and investigate before allowing another send.

## Upgrade on the bundled database

```sh
DUMP=mergebrief-$(date -u +%Y%m%dT%H%M%SZ).dump
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" --format=custom "$POSTGRES_DB"' > "$DUMP" \
  && docker compose exec -T postgres pg_restore --list < "$DUMP" > /dev/null \
  && curl -fsSLo docker-compose.yml https://github.com/idan91/mergebrief/releases/download/v1.6.0/docker-compose.yml \
  && docker compose pull api web worker \
  && docker compose stop api web worker \
  && docker compose up -d --wait
```

The chain stops at the first line that fails, with the old release still serving until the `stop` line:

1. **Back up.** The first two lines dump the database and check the archive opens. Keep the file until the new release has run for a while: it is the only way back across more than one release ([Roll back](#roll-back)).
2. **Fetch the release's compose file.** It replaces yours and pins that release's exact image. Your own edits live in `docker-compose.override.yml`, which the upgrade never touches. `.env` stays as it is.
3. **Pull.** `pull` fetches the new image for the three app services only, so the `postgres:17-alpine` image is left alone. A failed download stops the chain with nothing down.
4. **Stop, then start.** `stop` takes `api`, `web` and `worker` down together, so no old `worker` runs while the new `api` migrates. `up` leaves `postgres` running, starts the three, and `--wait` returns once `api` and `web` report healthy. `api` applies the migrations before it reports healthy; a long migration keeps `--wait` waiting for up to 5 minutes.

**Check:**

```sh
docker compose ps -a
docker compose exec api printenv SERVER_VERSION
docker compose logs api | grep db.version.upgrade
```

Every service is up, `api` and `web` read `healthy`, the version reads `1.6.0`, and the log has one `db.version.upgrade` line with `from` and `to`. The version notice disappears once the instance runs the newest release.

If `up` ends with `dependency failed to start` instead, the last line of `docker compose logs api` names what the api refused. A release that needs a new `.env` key lands here: see [A new required env key](#a-new-required-env-key).

## Upgrade on an external database

Under `MERGEBRIEF_AUTO_MIGRATE=false`, use [the next section](#upgrade-with-a-restricted-database-role) instead: this chain would start a release that exits until someone applies its migrations.

1. **Back up.** Take your provider's snapshot, or a dump ([Back up an external database](./backup-restore.md#back-up-an-external-database)).
2. **Upgrade.** Fetch both compose files, since the overlay belongs to the file it sits on, then pull, stop and start:

   ```sh
   curl -fsSLo docker-compose.yml https://github.com/idan91/mergebrief/releases/download/v1.6.0/docker-compose.yml \
     && curl -fsSLo docker-compose.external-db.yml https://github.com/idan91/mergebrief/releases/download/v1.6.0/docker-compose.external-db.yml \
     && docker compose pull api web worker \
     && docker compose stop api web worker \
     && docker compose up -d --wait
   ```

3. **Check** as for [the bundled database](#upgrade-on-the-bundled-database), without the `instance_version` query.

On a server set up by the [server guide](./server-deployment.md#9-upgrade-to-a-new-release), run these from a root shell, as that section says.

## Upgrade with a restricted database role

With `MERGEBRIEF_AUTO_MIGRATE=false`, `api` and `worker` never change the schema. At boot they compare the release's migrations with the database and exit 1 when it is behind, naming the pending count and the command that applies them. You apply them with a DSN whose role can run DDL, which should exist only for that one command.

1. **Back up**, as above.
2. **Fetch and pull.** Nothing stops yet, so a registry failure leaves the old release serving:

   ```sh
   curl -fsSLo docker-compose.yml https://github.com/idan91/mergebrief/releases/download/v1.6.0/docker-compose.yml \
     && curl -fsSLo docker-compose.external-db.yml https://github.com/idan91/mergebrief/releases/download/v1.6.0/docker-compose.external-db.yml \
     && docker compose pull api web worker
   ```

3. **Write the DDL DSN to a file**, `secrets/database-url.ddl`, with an editor so it stays out of your shell history. The command runs inside the `api` container, so an `sslrootcert` path in it is the container's path, not the host's.
4. **Migrate, delete the file, then start.** Run this only once step 2 ended without an error:

   ```sh
   DATABASE_URL_FILE= DATABASE_URL="$(cat secrets/database-url.ddl)" docker compose run --rm api migrate; migrated=$?
   rm secrets/database-url.ddl
   test "$migrated" -eq 0 && docker compose up -d --wait
   ```

   `DATABASE_URL_FILE` is blanked on that line because the file wins over the variable. `migrate` applies the app schema and the job queue's `graphile_worker` schema in one run. The file is deleted whether it succeeded or not, and `up` runs only when it succeeded, so a failed migrate leaves the old release serving. An interrupted run skips the delete: check that `secrets/database-url.ddl` is gone.

5. **Check** as for [the bundled database](#upgrade-on-the-bundled-database).

The services keep reading the runtime DSN from `secrets/database-url` throughout. The boot check covers the app schema only. The queue schema needs DDL whenever it is behind, and under a restricted role that surfaces as a permission error rather than a named refusal, so run `migrate` before the first start against a new database, and again whenever release notes say the bundled graphile-worker version moved.

## Roll back

A rollback runs an earlier release against the expanded schema. There is no down migration ([How migrations run](#how-migrations-run)). On an external database, fetch that release's `docker-compose.external-db.yml` beside the compose file in each step.

**Before rolling back a review writer**, turn off dispatch, drain requests and [check compatibility](#protect-reviews-during-the-change). Keep the guarded writer in service if the target can drop a plan, release a pending claim or accept a legacy submission. Switching off the new flag cannot protect an old writer that ignores it.

For an uncertain submission, the reviewer can run `mergebrief reviews <number> --revision <n> --attempt <preview-id>` on the original revision. Compare its status and GitHub review ID with GitHub. Preserve the claim and drafts if delivery cannot be established. Do not resubmit, edit the claim by hand or treat a timeout as a rejection. After rollback and upgrade, check that the same review IDs, plans and pending attempts remain.

### One release back

`vX.Y.Z` is the release you are going back to:

```sh
curl -fsSLo docker-compose.yml https://github.com/idan91/mergebrief/releases/download/vX.Y.Z/docker-compose.yml \
  && docker compose up -d --wait
```

A saved trigger condition with an `exclude` list is the exception: a release without `exclude` cannot read the stored block and holds every push. Before you roll back past the release that added it, remove each `exclude` list on the Instance tab and save, or save the conditions again after the rollback. While the two services run different releases, the `worker` decides: an older one holds every push, and a newer one checks the block as written. An older `api` beside a newer `worker` holds nothing by itself, though its Instance tab says the block cannot be read and that every push is held. A repository's `settings.yaml` that uses `include` or `exclude` is rejected by the older release, so the instance's conditions apply there alone.

Check `mergebrief.config.yaml` too. If its `triggerConditions` block uses `include` or `exclude`, the older `api` and `worker` refuse to start, even though the block was already copied into the database and changing it on the Instance tab leaves the file as it is. Remove the block from the file before you run the command above.

Rows the newer release wrote stay in the database and are picked up again when you upgrade. Expect one `db.version.ahead` warning from `api` or `worker`, or one from each, naming both versions. They keep running; the line records that a rollback happened.

**Check:** `docker compose exec api printenv SERVER_VERSION` prints `X.Y.Z`.

### Further back, or across a breaking release

Going back two or more releases, or past a breaking release, needs the dump you took before the first upgrade you are undoing. Anything written since that dump is lost.

1. Fetch the compose file of the release you are going back to, as above, without starting it. It goes first, so the restore starts the older release and not the newer one, which would migrate the dump forward again.
2. Restore the dump ([Restore in place](./backup-restore.md#restore-in-place)). On an external database, restore the provider's snapshot instead, then run `docker compose up -d --wait`.

An orchestrator rolls back to the previous task definition, which names the previous image tag. It needs a restore only in the case above.

## Breaking releases

A breaking release needs more than the upgrade: a new required or removed env key, a new Postgres major in the shipped compose file, a suspended expand-and-contract rule, or a manual data step. Its notes say which and list the steps. Any release still upgrades to the newest in one stop-and-start; the extra steps of every breaking release in the gap apply on top, in order.

### A new required env key

`api` refuses to boot and names the missing key as the last line of `docker compose logs api`. Add the key to `.env`, using the release's `env.example` asset for its shape, then:

```sh
docker compose up -d --wait
```

### The provider key moves into the database

From the release that seals the provider key, the worker no longer reads the model provider's key from the environment at each start. On its first start on that release it reads the key once, seals it in the database under a new key, `SETTINGS_KEY_V1`, and ignores the variable from then on ([Where the provider key lives](./secrets.md#where-the-provider-key-lives)).

1. **Before you upgrade, add the settings key** to `.env`, and keep the provider key's line where it is. Run this from the folder that holds `.env`:

   ```sh
   grep -q '^SETTINGS_KEY_V1=' .env || { key="$(openssl rand -base64 32)" && [ -n "$key" ] && printf '\nSETTINGS_KEY_V1=%s\n' "$key" >> .env; }
   ```

   It makes a new key and appends its line only when `.env` has no `SETTINGS_KEY_V1` line and `openssl` printed a key, so a second run changes nothing. Check: `grep -c '^SETTINGS_KEY_V1=' .env` prints `1`. If it prints more, an earlier command appended a line on each run, and the services read the last one. The worker sealed its secrets under the key it read on its first start on this release, which may be an earlier line, so move the extra lines to a file outside the folder and do not delete them yet. Leave only the last line with a value after `=`, and run `docker compose up -d`. If `docker compose logs worker` then shows `a Connection's secret does not open` with `reason: seal` and a `state` other than `retired`, that line is not the sealing key of a secret in use: put each saved line back in turn as the only `SETTINGS_KEY_V1` line and run `docker compose up -d`, until the new start logs no such line ([If the settings key changed or was lost](./secrets.md#if-the-settings-key-changed-or-was-lost)). A line with `state: retired` names a replaced secret the worker deletes about a day after it was replaced, and one with `reason: host-changed` is not about the settings key, so neither counts. If every line still logs one for a secret in use, a secret was saved again under another line: keep the line that logs the fewest and save each Connection it names again on the Instance tab of Settings. Delete the saved file once no such line is logged. If no line has a value, delete them all and run the command again.

   Without it the worker refuses boot with `worker composition: SETTINGS_KEY_V1: ...` and seals nothing; add it and run `docker compose up -d`.
2. **Upgrade** as usual.
3. **Check:** `docker compose logs worker | grep 'sealed in its Connection'` shows one line naming the provider.
4. **Remove the provider key's line** from `.env`, and the `generator.apiKeyEnv` line from `mergebrief.config.yaml` if it has one, then run `docker compose up -d`. Until you do, the worker logs a `warn` naming the variable at each start, and the Instance tab of Settings names both.
5. **Back up `.env` again:** a restored database opens its Connections only under the same `SETTINGS_KEY_V1`.

### Renamed and removed variables

A variable an older release read and a newer one renamed or moved into `mergebrief.config.yaml` refuses boot, or logs a warning, naming its replacement. Remove it from `.env`, set the replacement, then apply both files: `docker compose up -d`, then `docker compose restart api worker` ([Apply a change](./configuration.md#apply-a-change)). A replacement that is now an Instance setting, such as `generator.hugeSpanRatio` or `retention.auditDays`, is read from the file on the instance's first start only; after it, set the value on the Instance tab ([Where each setting lives](./configuration.md#where-each-setting-lives)).

| Variable | What happens | Replace it with |
| --- | --- | --- |
| `GENERATOR_API_KEY_ENV` | Set at all, even empty, the worker refuses boot. | Nothing: unset it. The provider's key is its Connection in the database. |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, or the variable `generator.apiKeyEnv` names | Read once, on the worker's first start on a release that seals the provider key, then ignored. While it is still set, the worker logs a `warn` naming it at each start. | The provider's Connection, which that first start writes. Add `SETTINGS_KEY_V1` to `.env` before you upgrade ([The provider key moves into the database](#the-provider-key-moves-into-the-database)). |
| `REVISION_NARRATIVE_ENABLED`, `HUGE_SPAN_RATIO` | Set and not empty, the worker refuses boot. | `generator.revisionNarrative`, `generator.hugeSpanRatio` |
| `AUDIT_RETENTION_DAYS`, `PR_RETENTION_DAYS` | Set and not empty, the worker refuses boot. | `retention.auditDays`, `retention.pullRequestDays` |
| `AUDIT_PRIVATE_WRITES` | Set at all, even empty, the api refuses boot: an empty value used to read as `false`. | `audit.privateWrites` |
| `MERGEBRIEF_UPDATE_CHECK`, `MERGEBRIEF_UPDATE_CHECK_URL` | Set and not empty, the api refuses boot. | `updateCheck.enabled`, `updateCheck.url` |
| `MERGEBRIEF_ATTACHMENT_QUOTA_FILES`, `MERGEBRIEF_ATTACHMENT_QUOTA_MB`, `MERGEBRIEF_ATTACHMENT_QUOTA_WINDOW_MINUTES`, `MERGEBRIEF_MEDIA_MAX_MB` | Set and not empty, the api refuses boot. | The `attachments` block |
| `MERGEBRIEF_URL_FALLBACK_TOKEN` | Read once, on the worker's first start on a release that seals it, then ignored. While it is still set, the worker logs a `warn` naming it at each start. | The `github` Connection, which that first start writes; an Operator replaces it on the Instance tab ([Replace the URL fallback token](./secrets.md#replace-the-url-fallback-token)). Add `SETTINGS_KEY_V1` to `.env` before you upgrade. |
| `MERGEBRIEF_URL_BOX_TOKEN` | Set and not empty, `api` and `worker` log one warning and ignore it. | `MERGEBRIEF_URL_FALLBACK_TOKEN` |
| `MERGEBRIEF_URL_BOX_TOKEN_REVIEWERS` | Set and not empty, `api` and `worker` log one warning and ignore it. | Nothing: removed |

Every key's format is in [configuration.md](./configuration.md#instance-config-mergebriefconfigyaml).

### A retention window over 36,500 days

From the release that caps the retention windows, `retention.pullRequestDays` or `retention.auditDays` over 36,500 in `mergebrief.config.yaml` refuses boot, as `retention: auditDays: must be at most 36500 days`. The file is still checked at each start even though its `retention` block is no longer read after the first one. Lower the line or delete it, then `docker compose up -d`. A window already stored over 36,500 days reads as keep forever until an Operator saves one on the **Data** sub-tab ([Change how long data is kept](../use/reviewing.md#change-how-long-data-is-kept)).

### A new Postgres major

The shipped compose file pins the Postgres major, 17 today. It moves only in a MergeBrief major release, flagged breaking. A new major cannot open an older major's data directory, so the data moves through a dump.

1. **Find the volume.** Its name starts with the compose project name, which is the folder's name by default:

   ```sh
   docker volume ls --filter name=postgres_data
   ```

2. **Dump with the old compose file still in place**, and check that the archive opens:

   ```sh
   DUMP=mergebrief-$(date -u +%Y%m%dT%H%M%SZ).dump
   docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" --format=custom "$POSTGRES_DB"' > "$DUMP" \
     && docker compose exec -T postgres pg_restore --list < "$DUMP" > /dev/null \
     && echo "dump ok: $DUMP"
   ```

3. **Only after it prints `dump ok`, in the same shell, replace the data.** `vX.Y.Z` is the breaking release, and `mergebrief_postgres_data` is the name step 1 printed. The first line refuses a missing or empty dump:

   > [!WARNING]
   > `docker volume rm` deletes the old data. Only the dump from step 2 brings it back.

   ```sh
   test -s "${DUMP:-}" \
     && curl -fsSLo docker-compose.next.yml https://github.com/idan91/mergebrief/releases/download/vX.Y.Z/docker-compose.yml \
     && docker compose down \
     && docker volume rm mergebrief_postgres_data \
     && mv docker-compose.next.yml docker-compose.yml \
     && docker compose up -d --wait postgres \
     && docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < "$DUMP" \
     && docker compose up -d --wait
   ```

4. **Check** with [Check a restore](./backup-restore.md#check-a-restore).

On an external database, use the provider's major-version upgrade instead. The supported floor is Postgres 16.

## Learn that a release exists

- **The version notice.** Every signed-in user sees a band under the header on Home and on the brief page: "MergeBrief 1.6.0 is available. This instance runs 1.4.0." with a **Release notes** link. When a release between yours and the newest is a [breaking release](#breaking-releases), the band adds "This upgrade needs an extra step; the release notes say which."
- **Dismissing it is per user, per release.** The band goes away for you; a dot on your avatar and a "MergeBrief 1.6.0 is available" row in the account menu, above Settings, stay until the instance runs that release. The dot clears the first time you open the menu. A newer release brings the band back.
- **A security release cannot be dismissed.** The band turns amber with a warning icon, leads with "MergeBrief 1.6.0 fixes a security issue.", and stays until the instance runs the fixing release or newer.
- **The api log.** One `update.available` line when a newer release first appears, and once after each boot while the instance is behind: `info`, or `warn` when a release in the gap fixes a vulnerability. Alert on the `warn` ([observability.md](./observability.md#event-vocabulary)).
- **`mergebrief auth status`** shows the server's version beside the newest release it knows of ([cli.md](../use/cli.md#versions)).
- **GitHub.** On the repository page, **Watch**, then **Custom**, then **Releases** emails you on every release. A feed reader can follow `https://github.com/idan91/mergebrief/releases.atom`.

All but the last come from [the update check](#turn-off-or-mirror-the-update-check). With it off, only GitHub tells you.

## Check the version you run

```sh
docker compose ps --format 'table {{.Service}}\t{{.Image}}'
docker compose exec api printenv SERVER_VERSION
```

The first lists the image each running container started from, such as `ghcr.io/idan91/mergebrief:1.4.0`. The second prints the version the api reports, such as `1.4.0`. A source build prints `dev`.

On the bundled database, this prints the version that last booted against the data:

```sh
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "select version from instance_version"'
```

## Turn off or mirror the update check

The api fetches one file, `version.json`, from this project's GitHub Releases at most once an hour. It drives the version notice, the `update.available` log line and the `latest` fields of `GET /api/version`.

The switch is an Instance setting. On a new instance, `updateCheck.enabled` in `mergebrief.config.yaml` sets it, and the api copies it on its first start and does not read the line again. After that, an Operator turns the check off or on with the **Version check** box on the Instance tab's **Overview** ([Turn the version check off](../use/reviewing.md#turn-the-version-check-off)), or from a browser session with `PUT /api/instance-settings/update-check`, no restart needed ([API changelog](../api-changelog.md)). Off, the api fetches nothing and drops the answer it held; on again, it fetches when the version is next read.

To fetch the file from a mirror on a network that blocks github.com, set the URL in `mergebrief.config.yaml`:

```yaml
updateCheck:
  url: https://mirror.example.com/version.json
```

Then restart the api, which reads the URL at boot ([Apply a change](./configuration.md#apply-a-change)):

```sh
docker compose restart api
```

**Check:** with the check off, `/api/version` carries `version` alone, with no `latest`. A failing check logs `update.check.fail` ([troubleshooting.md](./troubleshooting.md#the-update-check-fails)). Both keys are in [configuration.md](./configuration.md#updatecheck).

## Reference

### How migrations run

`api` and `worker` both apply the release's migrations at boot: the app schema first, then the `graphile_worker` job queue schema. `api` does it before it listens, `worker` before it claims a job. `web` holds no database. The app schema's migrations are recorded in `drizzle.__drizzle_migrations`, so a process that starts against an up-to-date database does nothing.

- **Whoever starts first migrates.** One Postgres advisory lock covers both steps in both services and in `migrate`, so one process applies and the others wait, then find nothing left. A process waiting past 5 minutes exits 1, after a `migration lock:` warning every 30 seconds.
- **It records the version.** The process that applies the migrations writes its version to the one-row `instance_version` table and logs `db.version.upgrade` with `from` and `to` when it moves forward. A check-only boot under `MERGEBRIEF_AUTO_MIGRATE=false` writes nothing.
- **A failed migration stops the boot.** `api` exits before it listens and `worker` refuses to start, each naming the error in its log. Neither serves against a half-migrated schema.
- **Release N-1 keeps working beside release N.** A schema change that drops, renames or tightens is split across two releases: an expand step that adds, copies or widens, then a contract step in the next release that drops, rewrites or tightens. So the old containers that serve for a few seconds during an upgrade keep working, and one release back needs no restore. The same promise covers the job payloads and the HTTP contract between `web` and `api`.
- **Stop-and-start jumps any distance; a rolling deploy goes one release at a time.** The upgrade above stops the old containers before starting the new ones, so it can go from 1.2.0 to 1.6.0 directly, applying each release's migrations in order in one boot. A rolling deploy, where old and new containers serve side by side, is promised only for N-1 beside N, so it takes each release in turn.

### What the update check sends

About a minute after it starts, then at most once an hour when a signed-in read of `/api/version` finds the last attempt older than an hour, the api fetches `version.json`. The read never waits on GitHub: it answers from the last snapshot while the fetch runs behind it. The browser asks every minute while a page is visible, so a new release shows within about an hour of its publication; that polled read logs its `api.access` line at `debug`.

The request carries nothing about your instance: no id, no version, no counts, a default User-Agent. GitHub sees the IP address and the time, as for any download. A `dev` build never checks. With more than one api, each replica fetches on its own schedule ([Run more than one api](./data-and-scaling.md#run-more-than-one-api)).
