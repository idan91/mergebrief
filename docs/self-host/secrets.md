# Rotate secrets

Find the secret in the table, then follow its steps. Most secrets live in `.env`, or in a file a `.env` variable names, and `api` and `worker` read them at boot. The model provider keys, the Notion and Jira credentials and the URL fallback token do not: the worker reads each from `.env` once, on its first start with it, seals it in the database as a Connection, and an Operator replaces it on the Instance tab of Settings after that ([Where the provider key lives](#where-the-provider-key-lives), [Where the tracker credentials live](#where-the-tracker-credentials-live), [Replace the URL fallback token](#replace-the-url-fallback-token)). A value in `.env` takes effect with `docker compose up -d` ([Apply a change](./configuration.md#apply-a-change)). A file, such as the one `GITHUB_APP_PRIVATE_KEY_PATH` or `DATABASE_URL_FILE` names, takes `docker compose restart api worker`, because compose cannot see a file's contents change. `web` holds none of these secrets and never needs a restart for them. Run every command in the folder that holds `docker-compose.yml` and `.env`.

| Secret | Variable | Steps |
| --- | --- | --- |
| Session key | `SESSION_KEY_V1`, `SESSION_KEY_REF` | [Rotate the session key](#rotate-the-session-key) |
| GitHub App private key | `GITHUB_APP_PRIVATE_KEY` or `GITHUB_APP_PRIVATE_KEY_PATH` | [Rotate the GitHub App private key](#rotate-the-github-app-private-key) |
| OAuth client secret | `GITHUB_OAUTH_CLIENT_SECRET` | [Rotate the OAuth client secret](#rotate-the-oauth-client-secret) |
| Webhook secret | `GITHUB_WEBHOOK_SECRET` | [Rotate the webhook secret](#rotate-the-webhook-secret) |
| Postgres password | `POSTGRES_PASSWORD`, or `DATABASE_URL` on an external database | [Change the Postgres password](#change-the-postgres-password) |
| URL fallback token | none after the worker's first start with `MERGEBRIEF_URL_FALLBACK_TOKEN` set: the `github` Connection in the database | [Replace the URL fallback token](#replace-the-url-fallback-token) |
| Model provider key | none after the worker's first start: the provider's Connection in the database | [Where the provider key lives](#where-the-provider-key-lives) |
| Settings key | `SETTINGS_KEY_V1`, `SETTINGS_KEY_REF` | [Rotate the settings key](#rotate-the-settings-key) |
| Tracker credential | none after the worker's first start with the tracker: its Connection in the database | [Rotate a tracker credential](#rotate-a-tracker-credential) |
| Host passphrase | `SETTINGS_PASSPHRASE` | [Require a host passphrase for loosening changes](./security-model.md#require-a-host-passphrase-for-loosening-changes): set the new value in `.env`, run `docker compose up -d`, and hand it to each Operator |
| OTLP header credential | the collector's own file, or `OTEL_EXPORTER_OTLP_HEADERS` and `OTEL_EXPORTER_OTLP_TRACES_HEADERS` | [Rotate an OTLP header credential](#rotate-an-otlp-header-credential) |
| A user's account or MergeBrief API token, not an instance secret | none | [If an account or token leaks](./security-model.md#if-an-account-or-token-leaks) |

## Rotate the session key

The session key encrypts each signed-in user's stored GitHub tokens. Rotate it under a new variable name, never by changing a value in place: existing tokens keep opening under the old name while new ones seal under the new one, and nobody is signed out.

1. **Add a new key** to `.env` under a new name, keeping `SESSION_KEY_V1`:

   ```sh
   openssl rand -base64 32
   ```

   ```dotenv
   SESSION_KEY_V1=<the current key, unchanged>
   SESSION_KEY_V2=<the new key>
   SESSION_KEY_REF=SESSION_KEY_V2
   ```

2. **Recreate the services:**

   ```sh
   docker compose up -d
   ```

   New sign-ins and every token refresh now seal under `SESSION_KEY_V2`. The worker never seals; it opens each stored token by the name it was sealed under, so it only needs both keys present.

3. **Keep `SESSION_KEY_V1` set until no stored token names it.** This count reaches 0 as users sign in again or their tokens refresh:

   ```sh
   docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "select count(*) from github_grant where key_ref = '\''SESSION_KEY_V1'\''"'
   ```

   On an external database, run the same query the [external way](./backup-restore.md#run-sql-on-an-external-database).

4. **Remove `SESSION_KEY_V1`** from `.env` once the count is 0, then run `docker compose up -d`.

**Check:** sign in from a private window. Removing a key while the count is above 0 breaks those users' GitHub calls until you set it back ([below](#if-the-session-key-changed-or-was-lost)).

### If the session key changed or was lost

Changing `SESSION_KEY_V1` in place, losing it, or removing any `SESSION_KEY_*` a stored token still names breaks every token sealed under that name. So does a ciphertext moved into another row, column or `key_ref` ([How GitHub tokens are stored](#how-github-tokens-are-stored)). What happens:

- Every request from those users that needs GitHub answers 500, and the api logs `token.decrypt.fail` at `error`. An access token fails at the user's next GitHub call, a refresh token when the access token next needs one.
- Nobody is signed out: their sessions and API tokens stay valid, and only the GitHub side fails, until the key matches again, the user signs out, or the session expires.
- Generating a pasted pull request for one of them fails until they sign in again.
- The worker's hourly sweep cannot revoke their tokens at GitHub. It logs `grant.revoke.fail` with `code: credential-unreadable` and deletes the stored token anyway; GitHub expires it on its own.

**Fix:** put the old value back under its old name and run `docker compose up -d`. If the old value is gone, each user recovers by signing out and in again, which seals a new token under the current key. An API token stays bound to the sign-in it was created from, so each user also revokes their old API tokens in `/settings` and creates new ones. **Check:** the user's next GitHub-backed request answers, and no new `token.decrypt.fail` line names their `reviewerId`.

## Rotate the GitHub App private key

`api` and `worker` both sign with it. GitHub accepts every private key the App holds, so the rotation has no gap.

1. On the App's settings page, open **Credentials** in the left sidebar, then **Key pairs**, and choose **New key**. Your browser downloads the new key as a PEM file. The old key keeps working.
2. Put the new PEM in `GITHUB_APP_PRIVATE_KEY` in `.env`, or replace the file `GITHUB_APP_PRIVATE_KEY_PATH` names.
3. Apply it: `docker compose up -d` for the inline key, `docker compose restart api worker` for a key file.
4. **Check:** push a commit to a pull request in an installed repository and confirm its brief generates. Boot reads the key but never shows it to GitHub, so a key GitHub does not accept fails only at the first call that needs the App.
5. Delete the old key under **Key pairs**.

## Rotate the OAuth client secret

`api` uses `GITHUB_OAUTH_CLIENT_SECRET` to finish a sign-in, to refresh a user's GitHub token and to revoke one; `worker` uses it to revoke the tokens its hourly sweep removes.

1. On the App's settings page, under **Client secrets**, choose **Generate a new client secret**. The old one keeps working.
2. Set `GITHUB_OAUTH_CLIENT_SECRET` in `.env` and run `docker compose up -d`.
3. **Check:** sign in from a private window.
4. Delete the old secret on GitHub.

Signed-in users notice nothing. A secret GitHub no longer accepts fails every sign-in, with `sign-in refused: GitHub refused the App's OAuth credentials` at `error` in the api log, and every token refresh, with `token.refresh.fail`.

## Rotate the webhook secret

The App holds one webhook secret, so GitHub and MergeBrief change together. Deliveries GitHub sends while the two differ answer 401, log `webhook.verify.fail`, and write nothing.

1. Generate a new secret. Boot refuses one under 32 characters:

   ```sh
   openssl rand -hex 32
   ```

2. Set it as the App's **Webhook secret** on GitHub, then at once set `GITHUB_WEBHOOK_SECRET` in `.env` and run `docker compose up -d`. Only `api` verifies deliveries, but `worker` parses the same variable, and both are recreated.
3. **Check:** on the App's **Advanced** tab, redeliver the newest delivery under **Recent Deliveries**. It answers `200`.

The worker resends the deliveries that failed in between ([how and when](./troubleshooting.md#other-webhook-answers)). To do it sooner, redeliver those from the **Advanced** tab. A `webhook.verify.fail` rate that stays up after the rotation means one side did not move.

## Change the Postgres password

The bundled `postgres` image reads `POSTGRES_PASSWORD` only when it creates an empty volume. After that, changing `.env` alone leaves the role's password as it was, while compose builds the `api` and `worker` connection string from the new value, so both fail to connect. Change the role first.

1. **Generate a password** and use it verbatim: it lands in a connection string unescaped ([Postgres credentials](./compose.md#1-postgres-credentials)).

   ```sh
   openssl rand -hex 24
   ```

2. **Stop the services that hold connections:**

   ```sh
   docker compose stop web api worker
   ```

3. **Set the role's password inside the container.** `\password` prompts twice and keeps the value out of your shell history and the server log:

   ```sh
   docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
   ```

   At the `psql` prompt:

   ```text
   \password
   \q
   ```

4. **Set `POSTGRES_PASSWORD` in `.env`** to the same value. If `.env` also carries a host `DATABASE_URL` for the bundled database, used by host tooling, update its password too.
5. **Start:**

   ```sh
   docker compose up -d --wait
   ```

   Compose recreates `postgres` with the new environment, which the image ignores, and `api` and `worker` with the connection string built from it. The data stays in the volume.

**Check:** `docker compose ps -a` shows `api` and `web` healthy and `worker` up.

`POSTGRES_USER` and `POSTGRES_DB` are first-boot only in the same way; changing them later needs the matching `ALTER ROLE` or `ALTER DATABASE`.

On an external database, change the password at the provider, then update `DATABASE_URL` and run `docker compose up -d`, or update the file `DATABASE_URL_FILE` names and run `docker compose restart api worker`.

## Replace the URL fallback token

The URL fallback token is the `github` Connection, sealed under the settings key like the provider's key. The worker's check asks GitHub whose token it is (`GET /user`), and the token serves only that account. The api opens it for that account's requests, and only the worker and the api open it. A fine-grained token carries an expiry date: replace it before that date.

- **The first start reads the variable once.** The first worker start with `MERGEBRIEF_URL_FALLBACK_TOKEN` set seals it as the `github` Connection and queues its check. A new value in `.env` changes nothing after that; each worker start logs a `warn` naming the variable while it is still set, and the Instance tab names it. Remove it, then run `docker compose up -d`.
- **The api needs the settings key.** Set `SETTINGS_KEY_V1` for the api as for the worker. Without it the api still starts, logs one `error` naming the key ref, and serves the token to nobody.
- **A token in use whose owner is not known yet reads Checking** and serves nobody, as after the first start when GitHub did not answer its check. The next request or URL job that would use it asks the worker to check it again, at most once a minute per process.
- **A token GitHub stops accepting reads Failing.** A paste or a read for a URL pull request that GitHub refuses on the token asks for its check again, and that check marks the row **Failing**. From then on it serves nobody until an Operator replaces it.

To replace or remove it, with no restart:

1. Make the new token on the same GitHub account as the old one. A token on another account serves only that account, and the previous owner's pasted private pull requests lose the fallback.
2. Open Settings, then the **Instance** tab, then **Connections**, and choose **Replace** on the GitHub row. Sign in again if asked, paste the token, enter the host passphrase if the instance sets one, and choose **Save and check**. **Remove connection** drops it.
3. **Check:** the row reads **Checking**, then **Connected** once GitHub names the token's owner. Until then the old token stays in use. The worker's `URL fallback token serves its owner only` line carries `ownerId`, the GitHub user id the token serves ([troubleshooting.md](./troubleshooting.md#github-refused-the-url-fallback-token)). A refused token reads **Token refused** ([troubleshooting.md](./troubleshooting.md#github-refused-the-url-fallback-token)).
4. Delete the old token on GitHub, under **Settings**, **Developer settings**, **Personal access tokens**.

## Where the provider key lives

The model provider's key is a Connection: one row of the database's `connection` table, encrypted under the settings key. The api seals a key an Operator saves and never opens one; only the worker opens it, and it reaches no log, error message or API answer. A CLI provider signs in its own way ([Subscription CLI providers](./generators.md#subscription-cli-providers)).

- **The first start reads the variable once.** On its first start with an API provider, the worker reads that provider's key from the variable `generator.apiKeyEnv` names in `mergebrief.config.yaml`, or, with none named, from `ANTHROPIC_API_KEY` for `anthropic`, `OPENAI_API_KEY` for `openai` and `OPENROUTER_API_KEY` for `openrouter`. It seals the key as the provider's Connection and logs `the provider key the environment held is now sealed in its Connection`. That start needs `SETTINGS_KEY_V1` and refuses boot without it.
- **The variable is never read again**, set or not, and neither is the `generator.apiKeyEnv` line. A new value in `.env` changes nothing: an Operator replaces the key on the Instance tab of Settings ([Replace or remove the provider key](#replace-or-remove-the-provider-key)). Each worker start logs a `warn` naming the variable while it is still set, and the Instance tab names the variable and the line to remove. Remove both, then run `docker compose up -d`.
- **No key at that first start** leaves the provider with no Connection. The worker boots and logs `worker composition: the anthropic Connection holds no key in use`, and every generation fails with "Generator configuration is invalid", naming the Connection. A key added to `.env` later is not read: save one on the Instance tab.
- **A key the provider refuses** (401 or 403) ends that run with "The model provider rejected the configured credentials." and marks the Connection `failing`. The worker sends the same key on the next run, until an Operator saves a new one. `openrouter`, and `openai` without a `baseUrl`, also check the key each time the worker builds the generator: at its start, and again after the stored generator settings or the key change. A key refused there does not stop the worker: it logs `worker composition: the provider refused the key of the openai Connection`, marks the Connection `failing` and starts, and every generation ends with "The model provider rejected the configured credentials." until an Operator saves a new key. While a key in use is `failing`, every Operator sees a band under the header on Home and on each brief, with **Open Connections**: it names the provider when one key fails, and counts them without naming any when two or more do. The **Connections** sub-tab of the Instance tab counts the failing keys too. Both clear once a new key passes its check, or once the failing key is removed.
- **The key is sealed for one host:** the provider's own, or the one `generator.baseUrl` named at the first start, as scheme, host name and port. Point `baseUrl` at another host, another port, or `http://` in place of `https://`, and the stored key does not open and is never sent there: generations fail, naming the Connection, until `baseUrl` names the first host again or an Operator saves the key again, which seals it for the host in effect then.

**Check:** this lists each Connection with its state, its host and the key's last four characters, never the key:

```sh
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "select type, state, host, last_four from connection"'
```

`anthropic|active|https://api.anthropic.com|…` means the worker generates on that key.

### Replace or remove the provider key

An Operator saves, replaces or removes a model provider's key on the Instance tab of Settings, with no restart. The page never shows a saved key, only its last four characters.

1. **Open the list.** Open Settings, then the **Instance** tab, then **Connections**. Anthropic, OpenRouter and OpenAI each have a row with a button, as do Notion and Jira ([Rotate a tracker credential](#rotate-a-tracker-credential)) and GitHub ([Replace the URL fallback token](#replace-the-url-fallback-token)).
2. **Save the new key.** Select **Connect** on a provider with no key, or **Replace** on one that has a key. Paste the key in the field and select **Save and check**.
3. **Answer what the page asks.** With a host passphrase set ([Require a host passphrase for loosening changes](./security-model.md#require-a-host-passphrase-for-loosening-changes)), the page asks for it before it saves. With a GitHub sign-in older than 15 minutes, it asks you to sign in again in a separate window, then saves. An API token is refused.
4. **The worker checks the key** within seconds: it sends the key to the provider's models endpoint and, for the provider the instance generates on, checks that the key can use the model. The page says "Key saved. Checking it with Anthropic." and the row reads **Checking** until the check ends. A provider that does not answer is tried five times over about two minutes.
5. **Check:** the page says "The Anthropic key is connected." and the row reads **Connected** with the new key's last four characters. Runs claimed from then on generate on it. The key it replaced stays sealed for 24 hours, so brief output is still scanned for it while runs that began on it finish, and the row says when it is deleted. The query above shows the new key as `active` and the old one as `retired`.

When the check fails, the page says "Anthropic refused the key.", the new key is deleted and the old key keeps working. The row says the new key was refused, and its button opens the form with the provider's own words above the field, until the next save.

**Remove the key** from the row's form: select **Remove connection**, then **Remove**, or **Keep** to leave it. The key in use is retired at once and deleted after the same 24 hours, a key still waiting for its check is deleted, and every generation on that provider fails, naming the Connection, until a key is saved.

The API takes the same calls from a browser session only: `PUT /api/instance-settings/connections/<provider>` with `{ "secret": "<the key>" }`, and `DELETE` on the same path ([API changelog](../api-changelog.md)).

| The page says | Cause | Fix |
| --- | --- | --- |
| "A key is 16 to 512 characters, with no spaces or line breaks." | The key is shorter or longer than that, or holds a space or a line break. | Paste the key again, whole and alone. |
| "That passphrase is wrong. Check it and try again." | The instance sets a host passphrase and you entered another one. | Enter the passphrase `SETTINGS_PASSPHRASE` holds. |
| "Too many wrong passphrases, so nothing was saved. Saving is locked for up to 15 minutes." | Too many wrong passphrases in a row. | Wait 15 minutes, then save again with the right one. |
| "Only an operator of this instance can change its connections. Nothing was saved." | Your account is not an Operator. | Ask an Operator to save the key. |
| "This instance cannot store keys until its settings key is set on the host." | The api's environment has no usable settings key, so it cannot seal the key. Its log has a `connection.seal.fail` line naming the variable. | Set `SETTINGS_KEY_V1` to the worker's value in the api's environment too, run `docker compose up -d`, then save again. |

## Where the tracker credentials live

Notion's token and Jira's account email and API token are Connections too, sealed and opened as the provider's key is. The Jira email rides inside the sealed secret beside the token, and the Jira site is sealed into the row's host (`https://<label>.atlassian.net`), so a credential saved for one site never opens for another.

- **The first start with each tracker reads its variables once:** `NOTION_TOKEN`, `JIRA_EMAIL` and `JIRA_API_TOKEN`, or the names a `contextSources:` entry gives, and the Jira site from that entry ([trackers.md](./trackers.md#add-the-credentials-and-boards-to-the-instance)). A Jira entry seals only when both its variables are set; a variable named but empty seals nothing.
- **The variables are never read again.** Each worker start logs a `warn` naming every one still set. Remove them, then run `docker compose up -d`.
- **A removed Connection is never sealed back** from `.env`: save a new credential instead ([Rotate a tracker credential](#rotate-a-tracker-credential)).
- **Only the worker opens them**, at each run's claim, and sends them only to `api.notion.com` and `api.atlassian.com`. The site's cloud-id lookup on `https://<label>.atlassian.net` carries no credential. The api seals a saved credential and never opens it; no API answer carries a token or the email, only the row's state, its Jira site and when it was checked.

## Rotate the settings key

`SETTINGS_KEY_V1` seals every Connection, as the session key seals GitHub tokens: AES-256-GCM, a fresh random IV for every secret, each ciphertext bound to its row's id, type, host and key name. Rotate it under a new name, never by changing the value in place.

1. **Add a new key** to `.env` under a new name, keeping `SETTINGS_KEY_V1`, and point `SETTINGS_KEY_REF` at it:

   ```dotenv
   SETTINGS_KEY_V1=<the current key, unchanged>
   SETTINGS_KEY_V2=<openssl rand -base64 32 output>
   SETTINGS_KEY_REF=SETTINGS_KEY_V2
   ```

2. Run `docker compose up -d`. At boot the worker opens each Connection under the key it names and seals it again under `SETTINGS_KEY_V2`.
3. **Check:** `docker compose logs worker | grep 're-sealed'` shows `Connections re-sealed under the current key ref` with a `count`, and this prints 0:

   ```sh
   docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "select count(*) from connection where sealed_secret is not null and key_ref <> '\''SETTINGS_KEY_V2'\''"'
   ```

4. **Remove `SETTINGS_KEY_V1`** from `.env` once the count is 0, then run `docker compose up -d`.

A Connection whose older key is already gone cannot be sealed again: the worker logs `a Connection sealed under an older key ref does not open` with its type and id, marks the row in use `failing` with a fixed reason saying the secret does not open under the settings key, and generations on that provider fail, naming the Connection. Set the older key again: the next boot, or the next job's reading, opens the row and asks for its check, and a passing check puts it back in use. Saving the secret again on the Instance tab works too.

### If the settings key changed or was lost

The worker refuses boot with `worker composition: SETTINGS_KEY_V1: ...` while the variable is unset, not base64 or not 32 bytes and the database holds a Connection or `.env` holds a secret to seal. With a different 32-byte value in it, the worker boots, logs `a Connection's secret does not open` for each row, and every generation on that provider fails with "Generator configuration is invalid", naming the Connection.

**Fix:** put the old value back under its old name and run `docker compose up -d`.

## Rotate a tracker credential

An Operator replaces the Notion token, or the Jira site, email and token, on the Instance tab of Settings, with no restart. The page never shows a saved token or email, only the token's last four characters and the Jira site. A token changed in `.env` changes nothing after the first start ([Where the tracker credentials live](#where-the-tracker-credentials-live)).

1. Create the new token: in the Notion integration's settings, or on Atlassian's API token page with only the `read:jira-work` scope ([trackers.md](./trackers.md#2-create-an-api-token-with-one-scope)). If the service replaces the old token at once, ticket reads fail until step 2 lands.
2. **Save it on the row.** Open Settings, then the **Instance** tab, then **Connections**, and select **Connect** on a Notion or Jira row with no token. On a row with one, select **Manage**, then **Replace** beside **Token**. For Jira, enter the site as the one name before `.atlassian.net`, such as `acme`, and the email of the Atlassian account that made the token. The page never shows a saved email, so **Replace** asks for it again. Paste the token and select **Save and check**. The page asks for the host passphrase or a fresh sign-in as a provider key save does.
3. **Check:** the page says "The Notion token is connected." and the row reads **Connected** with the new token's last four characters. `docker compose logs worker | grep connection.check` shows `outcome: passed` for the Connection. When the check fails, the page says "Notion refused the token." and the old credential stays in use. Then push to a pull request whose title names a ticket and confirm its brief reads it ([Check that a ticket is read](./trackers.md#check-that-a-ticket-is-read)).
4. Revoke the old token in Notion or Atlassian.

**Remove the token** from that form: select **Manage**, then **Replace** beside **Token**, then **Remove connection**, then **Remove**. That tracker's boards are skipped from the next run, the other trackers still read, and each run logs `generate: tracker skipped` ([trackers.md](./trackers.md#add-the-credentials-and-boards-to-the-instance)).

The API takes the same calls from a browser session only: `PUT /api/instance-settings/connections/notion` with `{ "secret": "<the token>" }`, or `PUT /api/instance-settings/connections/jira` with `{ "secret": "<the token>", "email": "<the account email>", "site": "<the site label>" }`, and `DELETE` on the same path ([API changelog](../api-changelog.md)).

The page refuses a token as it refuses a provider key ([Replace or remove the provider key](#replace-or-remove-the-provider-key)), saying "token" for "key". A Jira save adds two refusals:

| The page says | Cause | Fix |
| --- | --- | --- |
| "Enter the Jira site as the one name before .atlassian.net, such as acme." | The site holds a dot, a scheme or a path, such as `acme.atlassian.net`. | Enter only `acme`. |
| "Enter the email of the Atlassian account that owns the token." | The email has no `@`, or holds a space. | Enter the account's email address. |

## Rotate an OTLP header credential

A tracing backend's key belongs in a collector or agent beside the stack, as the [observability recipes](./observability.md#wire-your-stack) set up. There, rotate it in the collector's own file, such as `.env.otelcol`, and recreate that service:

```sh
docker compose up -d otel-collector
```

If `api` and `worker` send the credential themselves in `OTEL_EXPORTER_OTLP_HEADERS` or `OTEL_EXPORTER_OTLP_TRACES_HEADERS`:

1. Create the new credential at the backend, keeping the old one live.
2. Set the header value in `.env` (`key=value`, the value percent-encoded), then run `docker compose up -d`.
3. **Check:** `docker compose logs api worker | grep 'tracing on'` shows a line from each, then push a commit and find its new traces in the backend. A malformed header refuses boot while an endpoint is set.
4. Revoke the old credential at the backend.

## How GitHub tokens are stored

MergeBrief stores two kinds of secret: each signed-in user's GitHub access and refresh token pair, on its `github_grant` row, and each Connection's secret, a model provider's key, the Notion token, the Jira email and token, or the URL fallback token, on its `connection` row ([Where the provider key lives](#where-the-provider-key-lives), [Rotate the settings key](#rotate-the-settings-key)). Session cookies and API tokens are stored as SHA-256 hashes, so a database copy cannot replay them, and no other column is encrypted.

The pair is encrypted with AES-256-GCM under the key in a `SESSION_KEY_*` variable, with a fresh random IV for every token. The row's `key_ref` column names that variable. Each ciphertext is also bound to its grant row's id, its column and its `key_ref`, so a ciphertext copied into another row or column, or relabelled with another `key_ref`, no longer decrypts.

`SESSION_KEY_REF` names the variable new tokens are sealed under, `SESSION_KEY_V1` by default. It holds a name, never a key: a value that is not a variable name refuses boot ([configuration.md](./configuration.md#github-app-and-sign-in)).

A token the key cannot open fails the same way whatever the cause ([If the session key changed or was lost](#if-the-session-key-changed-or-was-lost)). If user A's encrypted token is copied into user B's row, B's GitHub-backed requests answer 500 and A's token is never sent.

The binding stops ciphertext moving between rows. It does not stop someone who can write to the database from inserting a session or API token row, or repointing an existing one, at user A's grant: that row then acts as A. Guard database write access as closely as the key.
