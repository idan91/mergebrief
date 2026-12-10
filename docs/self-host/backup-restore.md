# Back up and restore

Postgres is the only stateful part of an instance. Back up the database and the files that unlock it, keep both off the host, and test a restore before you need one.

Run every command in the folder that holds `docker-compose.yml` and `.env` ([What the host holds](./compose.md#what-the-host-holds)).

## What to back up

- **The database.** Every pull request, brief, delta, reviewer session and draft, API token, stored GitHub token and audit row ([What a dump holds](#what-a-dump-holds)).
- **The instance's files.** `.env`, `mergebrief.config.yaml`, and if you have them, `docker-compose.override.yml`, the `secrets/` folder and the App's private key file. Keep them in a password manager or an encrypted store. `.env` holds `SESSION_KEY_V1` and any later session key: a restored database needs the same keys to open the GitHub tokens it stores ([without them](./secrets.md#if-the-session-key-changed-or-was-lost)). It also holds `SETTINGS_KEY_V1`, which opens the model provider's key the database stores ([without it](./secrets.md#if-the-settings-key-changed-or-was-lost)).

A copy of the `postgres_data` volume's files taken while Postgres runs is not a consistent backup, and neither is a VM disk snapshot alone. Use `pg_dump`.

## Back up the bundled database

```sh
umask 077
DUMP=mergebrief-$(date -u +%Y%m%dT%H%M%SZ).dump
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" --format=custom "$POSTGRES_DB"' > "$DUMP" \
  && docker compose exec -T postgres pg_restore --list < "$DUMP" > /dev/null \
  && echo "dump ok: $DUMP"
```

`umask 077` makes the dump readable by you alone for the rest of this shell: it holds every pull request, brief and reviewer comment. `--format=custom` is compressed, and `pg_restore` can restore it selectively. `pg_restore --list` reads only the archive's table of contents, so it proves the file opens; the `pg_dump` exit code proves the dump completed.

**Check:** the chain prints `dump ok` and the file name, and `ls -l` shows the file as `-rw-------`. Then copy the file off the host, for example to your own computer:

```sh
scp <user>@<host>:<instance-folder>/mergebrief-*.dump .
```

## Back up an external database

Turn on your provider's snapshots or point-in-time recovery; they are the first line of backup. A dump adds a copy outside the provider and is how you move to another database.

The dump runs `pg_dump` from the `postgres:17-alpine` image, which reads Postgres 16 and 17 servers. It reads the connection string from `secrets/database-url`, the file the [server guide](./server-deployment.md#store-the-connection-string) creates, so the password never reaches your shell history or the command line. On a server set up by the server guide, run it from a root shell (`sudo -s`): `sudo` in front of the line would drop the `DATABASE_URL` it sets.

With a provider whose certificate chains to a public root, such as Neon:

```sh
umask 077
DUMP=mergebrief-$(date -u +%Y%m%dT%H%M%SZ).dump
DATABASE_URL="$(cat secrets/database-url)" docker run --rm -e DATABASE_URL -e PGSSLROOTCERT=system \
    postgres:17-alpine sh -c 'pg_dump --format=custom "$DATABASE_URL"' > "$DUMP" \
  && docker run --rm -i postgres:17-alpine pg_restore --list < "$DUMP" > /dev/null \
  && echo "dump ok: $DUMP"
```

With a provider CA mounted for the services, such as Supabase or RDS, mount it at the same path, so the `sslrootcert` in the connection string resolves:

```sh
umask 077
DUMP=mergebrief-$(date -u +%Y%m%dT%H%M%SZ).dump
DATABASE_URL="$(cat secrets/database-url)" docker run --rm -e DATABASE_URL \
    -v "$PWD/secrets/provider-ca.pem:/etc/ssl/certs/provider-ca.pem:ro" \
    postgres:17-alpine sh -c 'pg_dump --format=custom "$DATABASE_URL"' > "$DUMP" \
  && docker run --rm -i postgres:17-alpine pg_restore --list < "$DUMP" > /dev/null \
  && echo "dump ok: $DUMP"
```

`sslmode=verify-full` makes `pg_dump` verify the server's certificate. Without `PGSSLROOTCERT=system` or a mounted CA it fails with `root certificate file "/root/.postgresql/root.crt" does not exist`.

**Check:** the chain prints `dump ok`. Copy the file off the host.

## Schedule backups

Save one of these scripts as `backup.sh` in the instance folder. Each dumps the database into `backups/`, deletes a dump that does not open, keeps 14 days on the host, and copies the new dump off the host. A dump left only on the host is lost with it.

The copy line uses [rclone](https://rclone.org/), which reaches S3, Backblaze B2, Google Drive, SFTP and most other storage. Install it and create a remote named `offsite` with `sudo rclone config`, as root, since the script runs as root. With the AWS CLI instead, replace the line with `aws s3 cp "$dump" s3://<your-bucket>/mergebrief/`.

**Bundled database:**

```sh
#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")"
mkdir -p backups
dump="backups/mergebrief-$(date -u +%Y%m%dT%H%M%SZ).dump"
if ! docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" --format=custom "$POSTGRES_DB"' > "$dump" \
  || ! docker compose exec -T postgres pg_restore --list < "$dump" > /dev/null; then
  rm -f "$dump"
  exit 1
fi
find backups -name 'mergebrief-*.dump' -mtime +14 -delete
rclone copy "$dump" offsite:mergebrief-backups/
```

**External database**, reading the connection string from `secrets/database-url` as in [Back up an external database](#back-up-an-external-database):

```sh
#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")"
mkdir -p backups
dump="backups/mergebrief-$(date -u +%Y%m%dT%H%M%SZ).dump"
DATABASE_URL="$(cat secrets/database-url)"
export DATABASE_URL
if ! docker run --rm -e DATABASE_URL -e PGSSLROOTCERT=system \
       postgres:17-alpine sh -c 'pg_dump --format=custom "$DATABASE_URL"' > "$dump" \
  || ! docker run --rm -i postgres:17-alpine pg_restore --list < "$dump" > /dev/null; then
  rm -f "$dump"
  exit 1
fi
find backups -name 'mergebrief-*.dump' -mtime +14 -delete
rclone copy "$dump" offsite:mergebrief-backups/
```

With a provider CA, replace `-e PGSSLROOTCERT=system` with `-v "$PWD/secrets/provider-ca.pem:/etc/ssl/certs/provider-ca.pem:ro"`.

Run it once by hand:

```sh
chmod 700 backup.sh
sudo ./backup.sh && ls -l backups && sudo rclone ls offsite:mergebrief-backups/
```

**Check:** `backups/` holds one new `.dump` file, readable by root alone, and the last command lists the same file name at the remote.

Then run it daily, with a systemd timer or cron. `/opt/mergebrief` below is a placeholder: use the instance folder's path, which `pwd` prints.

**systemd timer:**

```sh
sudo tee /etc/systemd/system/mergebrief-backup.service > /dev/null <<'EOF'
[Unit]
Description=MergeBrief database backup
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
ExecStart=/opt/mergebrief/backup.sh
EOF
sudo tee /etc/systemd/system/mergebrief-backup.timer > /dev/null <<'EOF'
[Unit]
Description=Daily MergeBrief database backup

[Timer]
OnCalendar=*-*-* 03:15:00
Persistent=true

[Install]
WantedBy=timers.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now mergebrief-backup.timer
```

**Check:** `systemctl list-timers mergebrief-backup.timer` shows the next run. `sudo systemctl start mergebrief-backup.service` runs it now; `journalctl -u mergebrief-backup.service` shows a failure.

**cron:** add this line with `sudo crontab -e`:

```text
15 3 * * * /opt/mergebrief/backup.sh >> /var/log/mergebrief-backup.log 2>&1
```

**Check:** the next morning, `backups/` holds a new dump, `sudo rclone ls offsite:mergebrief-backups/` lists it, and the log holds no error.

## Restore in place

Restore a dump into the same instance, for example after a bad upgrade. Anything written since the dump is lost. To go back to an older release at the same time, fetch that release's `docker-compose.yml` first ([Roll back](./upgrade.md#further-back-or-across-a-breaking-release)).

### On the bundled database

1. **Find the volume.** Its name starts with the compose project name, which is the folder's name by default:

   ```sh
   docker volume ls --filter name=postgres_data
   ```

2. **Replace the data.** Set `DUMP` to the file, and use the volume name step 1 printed:

   > [!WARNING]
   > `docker volume rm` deletes the database. Only the dump brings it back. Check that `pg_restore --list` opens the file before you run this.

   ```sh
   DUMP=mergebrief-20260803T091500Z.dump
   test -s "$DUMP" \
     && docker compose down \
     && docker volume rm mergebrief_postgres_data \
     && docker compose up -d --wait postgres \
     && docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < "$DUMP" \
     && docker compose up -d --wait
   ```

   `postgres` starts alone, so no `api` or `worker` migrates or drains jobs against a half-restored database. `--wait` holds the restore until Postgres accepts connections.

3. **Check** with [Check a restore](#check-a-restore).

### On an external database

Restore the provider's snapshot or point-in-time copy with the provider's tools, then point the instance at it if its address changed, and run `docker compose up -d --wait`. To restore a dump instead, restore it into a new, empty database as in [Move to an external database](#move-to-an-external-database), steps 4 to 6.

## Restore to a new host

Use this to move an instance, or to rebuild it after the old host is gone. Anything written after the dump you restore is lost.

1. **Prepare the new host.** It needs Docker Engine with Docker Compose 2.24.4 or newer (`docker compose version` prints it) and an empty folder for the instance ([Prerequisites](./README.md#prerequisites)). Run every later command in that folder.

2. **Get a dump and the version it came from.**

   - **The old host still runs:** stop the app so nothing is written after the dump, note its version, then dump:

     ```sh
     docker compose exec api printenv SERVER_VERSION
     docker compose stop api web worker
     umask 077
     DUMP=mergebrief-$(date -u +%Y%m%dT%H%M%SZ).dump
     docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" --format=custom "$POSTGRES_DB"' > "$DUMP" \
       && docker compose exec -T postgres pg_restore --list < "$DUMP" > /dev/null \
       && echo "dump ok: $DUMP"
     ```

   - **The old host is gone:** take the newest dump from your off-host copy. The dump records the version that last wrote it, in the `instance_version` table; read it on the new host:

     ```sh
     DUMP=mergebrief-20260803T091500Z.dump
     docker run --rm -i postgres:17-alpine pg_restore --data-only --table=instance_version --file=- < "$DUMP" | grep -A1 '^COPY'
     ```

     The line after `COPY public.instance_version` reads `t`, the version such as `1.4.0`, and a timestamp. If you cannot read it, use the newest release in step 4: a dump restores under the same or a newer release ([What a dump holds](#what-a-dump-holds)).

   On an external database the data stays where it is: skip the dump here and the restore in step 5, read the version with `select version from instance_version` ([Check a restore](#check-a-restore)), and keep any old stack stopped, since two stacks on one database would take the same jobs.

3. **Copy the files to the new host:** the dump, `.env`, `mergebrief.config.yaml`, and if you have them `docker-compose.override.yml`, the `secrets/` folder and the App's private key file. Then give each file the owner the containers read it as, UID 1000:

   ```sh
   chmod 600 .env
   chmod 644 mergebrief.config.yaml
   chmod 700 secrets
   sudo chown 1000:1000 secrets/github-app.pem secrets/database-url
   sudo chmod 400 secrets/github-app.pem secrets/database-url
   ```

   Name the files you have: the key file is the one `GITHUB_APP_PRIVATE_KEY_PATH` names, and `secrets/database-url` exists only on an external database. `secrets/provider-ca.pem` stays `644`.

4. **Fetch that release's files** into the folder, with the version from step 2. On an external database, fetch `docker-compose.external-db.yml` too:

   ```sh
   curl -fsSLo docker-compose.yml https://github.com/idan91/mergebrief/releases/download/vX.Y.Z/docker-compose.yml
   ```

5. **Restore and start:**

   ```sh
   DUMP=mergebrief-20260803T091500Z.dump
   test -s "$DUMP" \
     && docker compose up -d --wait postgres \
     && docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < "$DUMP" \
     && docker compose up -d --wait
   ```

   On an external database, run only the last line.

6. **Move the address.** Keeping the hostname: point its DNS record at the new host, and set up the reverse proxy there ([Terminate TLS](./compose.md#2-terminate-tls-at-a-reverse-proxy)). Changing it: set the new origin as `PUBLIC_BASE_URL` in `.env`, change the App's **Homepage URL**, **Callback URL** and **Webhook URL** to match ([github-app.md](./github-app.md#set-the-callback-url-and-sign-in-options)), then run `docker compose up -d`.
7. **Check** with [Check a restore](#check-a-restore), then redeliver a webhook and sign in ([Check the App](./github-app.md#check-the-app)).
8. **Make it last:** [start on boot](./compose.md#start-on-boot) and [schedule backups](#schedule-backups) on the new host.

If the old host still exists, keep it stopped. Once the new host passes its checks, remove the old one's containers and data with `docker compose down --volumes --rmi all` there, then delete its copies of `.env` and the other files. Leave the App, its installations and the attachment branches alone: they now serve the new host, so the rest of [Uninstall](./uninstall.md) does not apply.

## Move to an external database

This moves a running instance's data from the bundled Postgres to a managed one. To start over on an empty database instead, the [server guide](./server-deployment.md#move-an-existing-server-to-a-managed-database) has the shorter path.

1. **Fetch the overlay for the release you run.** `grep` prints the pinned version; `1.4.0` is `v1.4.0` in the URL:

   ```sh
   grep 'image: ghcr.io/idan91/mergebrief' docker-compose.yml
   curl -fsSLo docker-compose.external-db.yml https://github.com/idan91/mergebrief/releases/download/v1.4.0/docker-compose.external-db.yml
   ```

2. **Stop the app and dump:**

   ```sh
   docker compose stop api web worker
   umask 077
   DUMP=mergebrief-$(date -u +%Y%m%dT%H%M%SZ).dump
   docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" --format=custom "$POSTGRES_DB"' > "$DUMP" \
     && docker compose exec -T postgres pg_restore --list < "$DUMP" > /dev/null \
     && echo "dump ok: $DUMP"
   ```

   Keep this shell open: step 5 reads `$DUMP`.

3. **Stop the bundled database** before you change `.env`. Leave out `-v`, which would delete the volume:

   ```sh
   docker compose down
   ```

4. **Create the external database and store its connection string.** Follow your provider's steps in the [server guide](./server-deployment.md#5b-managed-database), then steps 1 to 4 of [Store the connection string](./server-deployment.md#store-the-connection-string). Do not start the stack yet: the restore needs an empty database.
5. **Restore into it.** `--no-owner --no-privileges` gives every object to the role in the connection string, since the bundled database's `mergebrief` role does not exist there. With a provider CA, add the `-v` mount from [Back up an external database](#back-up-an-external-database) and drop `-e PGSSLROOTCERT=system`:

   ```sh
   DATABASE_URL="$(cat secrets/database-url)" docker run --rm -i -e DATABASE_URL -e PGSSLROOTCERT=system \
     postgres:17-alpine sh -c 'pg_restore --no-owner --no-privileges -d "$DATABASE_URL"' < "$DUMP"
   ```

   It exits 0 when every object restored.

6. **Start:**

   ```sh
   docker compose up -d --wait
   ```

7. **Check** with [Check a restore](#check-a-restore).

The old `postgres_data` volume stays on the host, unused. Keep it until you trust the new database.

## Run SQL on an external database

The pages' `psql` commands use `docker compose exec postgres`, which exists only with the bundled database. On an external one, run the same SQL through `psql` in `postgres:17-alpine`, reading the connection string from `secrets/database-url` as the dump does. Put each statement in its own `-c`:

```sh
DATABASE_URL="$(cat secrets/database-url)" docker run --rm -e DATABASE_URL -e PGSSLROOTCERT=system \
  postgres:17-alpine sh -c 'psql "$DATABASE_URL" -c "select version from instance_version"'
```

With a provider CA mounted for the services, replace `-e PGSSLROOTCERT=system` with the same `-v "$PWD/secrets/provider-ca.pem:/etc/ssl/certs/provider-ca.pem:ro"` mount the dump uses. **Check:** it prints the version row.

## Check a restore

On the bundled database:

```sh
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select count(*) from pull_request" -c "select count(*) from brief" -c "select version from instance_version"'
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/readyz
```

On an external database, run the same three queries the [external way](#run-sql-on-an-external-database):

```sh
DATABASE_URL="$(cat secrets/database-url)" docker run --rm -e DATABASE_URL -e PGSSLROOTCERT=system \
  postgres:17-alpine sh -c 'psql "$DATABASE_URL" -c "select count(*) from pull_request" -c "select count(*) from brief" -c "select version from instance_version"'
```

The counts match what you expect, and `/readyz` prints `200`: the web tier answers 200 only when the api's own readiness check reaches the database. Then open a pull request you know had a brief and confirm it renders.

## What a dump holds

A dump holds every pull request, brief, delta, comparison mark, revision narrative, disposition, reviewer session, draft comment, API token, stored GitHub token and audit row: everything a reviewer can see in the web app. Session cookies and API tokens are stored as hashes; GitHub tokens are encrypted under the session key in `.env` ([How GitHub tokens are stored](./secrets.md#how-github-tokens-are-stored)). Treat a dump like `.env`: together they open every user's GitHub tokens.

It does not hold `.env`, `mergebrief.config.yaml` or any other host file.

A dump carries the schema of the release that took it. Restoring it under the same or a newer release works: the services migrate it forward at boot. Restoring it under an older release is a rollback, safe one release back only ([Roll back](./upgrade.md#roll-back)).
