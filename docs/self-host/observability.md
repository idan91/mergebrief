# Logs, alerts and tracing

Every MergeBrief process writes structured JSON to stdout, one line per event. There are no log files, no telemetry back to anyone, and no `/metrics` endpoint: you ship the log lines to your own stack, alert on a small set of named events, and count from the logs whatever you want to graph. Product terms such as held push and Entry comment are defined in the [glossary](../glossary.md). Traces are optional and off until you point the processes at an OTLP endpoint.

## Quick start

1. **Ship the logs.** Pick the recipe for your stack under [Wire your stack](#wire-your-stack). Each one reads the compose services' stdout and keeps `service` as the only label.
2. **Alert on these five events.** Every line that matters carries an `evt` name, a stable contract ([Event vocabulary](#event-vocabulary)):

   | Alert on | Rule | What it means |
   | --- | --- | --- |
   | `job.retries.exhausted` | Any occurrence | A push's brief gave up for good. This is the worker alert. |
   | `provider.error` with `kind` `auth` or `provider-spend-limit` | Any occurrence | The model provider refused the key, or its account hit a spend limit. No brief generates until you fix it. |
   | `webhook.dispatch.fail` | Any occurrence | A correctly signed GitHub delivery failed to save or queue. |
   | `token.decrypt.fail` | Any occurrence | The session key cannot open stored GitHub tokens ([what fails](./secrets.md#if-the-session-key-changed-or-was-lost)). |
   | `webhook.verify.fail` | A sustained rate, never a single hit | After a secret rotation, one side kept the old webhook secret. Single hits are internet scanners. |

3. **Check** that lines arrive and parse:

   ```sh
   docker compose logs --no-log-prefix --tail 1 api | jq '{level, evt, msg}'
   ```

   It prints one parsed line, such as an `api.access` request line. Then search your log backend for `evt="api.access"` and confirm the same lines are there.

The [event vocabulary](#event-vocabulary) marks a few more events worth an alert once these are in place, such as `audit.fail` and `db.version.ahead`.

## Wire your stack

### Grafana and Loki

Grafana ended support for Promtail on March 2, 2026; this recipe uses Grafana Alloy, its replacement. An existing Promtail config converts with `alloy convert --source-format=promtail`.

Run Alloy beside the stack with read access to the Docker socket:

```yaml
# docker-compose.override.yml
services:
  alloy:
    image: grafana/alloy:<version>   # pin a release from github.com/grafana/alloy/releases
    command: ["run", "--storage.path=/var/lib/alloy/data", "/etc/alloy/config.alloy"]
    volumes:
      - ./config.alloy:/etc/alloy/config.alloy:ro
      - /var/run/docker.sock:/var/run/docker.sock:ro
```

```alloy
// config.alloy
discovery.docker "containers" {
  host = "unix:///var/run/docker.sock"
}

discovery.relabel "compose_service" {
  targets = []

  rule {
    source_labels = ["__meta_docker_container_label_com_docker_compose_service"]
    target_label  = "service"
  }
}

loki.source.docker "containers" {
  host          = "unix:///var/run/docker.sock"
  targets       = discovery.docker.containers.targets
  relabel_rules = discovery.relabel.compose_service.rules
  forward_to    = [loki.write.default.receiver]
}

loki.write "default" {
  endpoint {
    url = "http://loki:3100/loki/api/v1/push"
  }
}
```

`http://loki:3100` resolves only when Loki runs on the same compose network as Alloy, for example as another service in `docker-compose.override.yml`. For a Loki elsewhere, put its own address in `url`. Keep `service` as the only label: everything else is read from the JSON at query time. **Check:** in Grafana, `{service="api"}` returns lines.

Useful LogQL:

```logql
# every first-class event, parsed (api and worker write them; web writes none)
{service=~"api|worker"} | json | evt != ``

# slow requests
{service="api"} | json | evt = `api.access` | durationMs > 1000

# one push's worker story, by its internal pull request row id (see Follow one push)
{service="worker"} | json | prId = `<internal-pr-row-id>`
```

Alert rules for the five events:

```yaml
groups:
  - name: mergebrief
    rules:
      - alert: WorkerRetriesExhausted
        expr: sum(count_over_time({service="worker"} | json | evt = `job.retries.exhausted` [15m])) > 0
        labels: { severity: critical }
      - alert: ProviderAuthBroken
        expr: sum(count_over_time({service="worker"} | json | evt = `provider.error` | kind = `auth` [15m])) > 0
        labels: { severity: critical }
      - alert: ProviderSpendLimitReached
        expr: sum(count_over_time({service="worker"} | json | evt = `provider.error` | kind = `provider-spend-limit` [15m])) > 0
        labels: { severity: critical }
      - alert: WebhookDispatchFailed
        expr: sum(count_over_time({service="api"} | json | evt = `webhook.dispatch.fail` [15m])) > 0
        labels: { severity: critical }
      - alert: SessionKeyMismatch
        expr: sum(count_over_time({service="api"} | json | evt = `token.decrypt.fail` [15m])) > 0
        labels: { severity: critical }
      - alert: WebhookVerifyFailSustained
        # a sustained rate, not raw hits: scanners trip a > 0 rule daily
        expr: sum(rate({service="api"} | json | evt = `webhook.verify.fail` [30m])) > 0.05
        labels: { severity: warning }
```

### Datadog

Point the Agent's Docker log collection at the compose services; the JSON lines parse on their own. Two settings matter: map `level` with the log status remapper (the values are strings, not numbers), and add a facet on `evt`. Then create monitors on:

- `@evt:job.retries.exhausted`, any occurrence
- `@evt:provider.error @kind:auth`, any occurrence
- `@evt:provider.error @kind:provider-spend-limit`, any occurrence
- `@evt:webhook.dispatch.fail`, any occurrence
- `@evt:token.decrypt.fail`, any occurrence
- `@evt:webhook.verify.fail`, a rate-based monitor

To send traces to the same Agent, run it beside the stack and point every process at its OTLP receiver. The Agent holds the API key, so no MergeBrief process needs OTLP headers:

```yaml
# docker-compose.override.yml
services:
  datadog-agent:
    image: gcr.io/datadoghq/agent:7
    # Its own file, not .env: api and worker load .env, and the key is the Agent's alone.
    env_file: ./.env.datadog
    environment:
      HOST_PROC: /proc
      DD_OTLP_CONFIG_RECEIVER_PROTOCOLS_HTTP_ENDPOINT: 0.0.0.0:4318
      DD_LOGS_ENABLED: "true"
      DD_LOGS_CONFIG_CONTAINER_COLLECT_ALL: "true"
      # Only this stack's containers, not everything else on the host.
      DD_CONTAINER_EXCLUDE_LOGS: "name:.*"
      DD_CONTAINER_INCLUDE_LOGS: "image:^ghcr\\.io/idan91/mergebrief"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - /var/lib/docker/containers:/var/lib/docker/containers:ro
      - /proc/:/host/proc/:ro
      - /sys/fs/cgroup/:/host/sys/fs/cgroup:ro
```

```sh
# .env.datadog
DD_API_KEY=<your-api-key>
DD_SITE=datadoghq.com

# .env
OTEL_EXPORTER_OTLP_ENDPOINT=http://datadog-agent:4318
OTEL_RESOURCE_ATTRIBUTES=deployment.environment=production
```

Run `docker compose up -d`. `HOST_PROC: /proc` is not optional: without it the Agent's OTLP pipeline fails at start with "process does not exist" and port 4318 never opens. Datadog's log pipeline detects the `trace_id` and `span_id` attributes on the JSON lines without a remapper.

### CloudWatch

Use the `awslogs` driver (or FireLens) per service instead of `json-file`; rotation becomes the log group's retention policy. Create a metric filter per alert, such as `{ $.evt = "job.retries.exhausted" }`, and alarm on a sum of at least 1. Give `webhook.verify.fail` a rate-style alarm instead, such as at least 20 in 30 minutes.

### Any OTLP backend for traces

For Grafana Cloud, Honeycomb, a self-hosted Tempo or Jaeger, or anything else that accepts OTLP, run an OpenTelemetry Collector beside the stack and let it hold the backend's credentials:

```yaml
# docker-compose.override.yml
services:
  otel-collector:
    image: otel/opentelemetry-collector-contrib:0.140.0
    command: ["--config=/etc/otelcol/config.yaml"]
    # Its own file, not .env: api and worker load .env, and the backend's
    # credentials are the collector's alone.
    env_file: ./.env.otelcol
    volumes:
      - ./otelcol.yaml:/etc/otelcol/config.yaml:ro
```

```yaml
# otelcol.yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318
processors:
  memory_limiter:
    check_interval: 1s
    limit_percentage: 80
    spike_limit_percentage: 25
  batch: {}
exporters:
  otlphttp:
    endpoint: ${env:OTLP_BACKEND_ENDPOINT}
    headers:
      Authorization: ${env:OTLP_BACKEND_AUTH}
service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [memory_limiter, batch]
      exporters: [otlphttp]
```

```sh
# .env.otelcol
OTLP_BACKEND_ENDPOINT=<your backend's OTLP/HTTP endpoint>
OTLP_BACKEND_AUTH=<the Authorization header value it expects>

# .env
OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318
```

Run `docker compose up -d` to start the collector and recreate the services. Logs keep their own path (one of the recipes above); every line written inside a trace carries `trace_id` and `span_id` for the backend to join on.

## Count things from the logs

There is no `/metrics` endpoint to scrape. The numbers worth graphing are already fields on log lines, so derive them in your log backend. In LogQL:

```logql
# briefs finished per hour
sum(count_over_time({service="worker"} | json | evt = `generation.succeeded` [1h]))

# pushes held by trigger conditions per hour
sum(count_over_time({service="worker"} | json | evt = `generation.hold` [1h]))

# model-call time, p95 over an hour, per kind (brief, delta, revision-narrative)
quantile_over_time(0.95, {service="worker"} | json | evt = `generation.complete` | unwrap durationMs [1h]) by (kind)

# queue wait before a run starts, p95 over an hour
quantile_over_time(0.95, {service="worker"} | json | evt = `generation.start` | unwrap waitMs [1h])

# API requests per status
sum by (status) (count_over_time({service="api"} | json | evt = `api.access` [5m]))

# every named event, per name
sum by (evt) (count_over_time({service=~"api|worker"} | json | evt != `` [1h]))
```

In Datadog, generate a metric from logs on the same queries (count of `@evt:generation.succeeded`, a distribution of `@durationMs` for `@evt:generation.complete`). In CloudWatch, a metric filter takes a value from the line, such as `$.durationMs` for `{ $.evt = "generation.complete" }`.

Today's started runs against the daily cap come from the API, not the logs: `mergebrief spend`, for an operator ([spend-cap.md](./spend-cap.md#see-todays-count)).

## Health checks

`api` and `web` each answer two paths outside `/api`, with no session or token and a tiny constant JSON body:

| Path | On `api` | On `web` |
| --- | --- | --- |
| `GET /healthz` | Always 200 `{"ok":true}`, even while the database is down | Always 200 `{"ok":true}`, even while the api is down |
| `GET /readyz` | 200 when one `SELECT 1` reaches Postgres, else 503 `{"ok":false}` | 200 when the api's own `/readyz` answers within 2 seconds, else 503 |

- **Restart policies and container health checks use `/healthz` only.** A database blip should take the instance out of the load balancer through `/readyz`, never restart it.
- **The worker has no HTTP surface.** Compose restarts it after a crash (`restart: on-failure`), while a configuration error exits 0 and stays down. Watch for `Exited (0)` in `docker compose ps -a`; the last line of `docker compose logs worker` names the reason ([A service exits with code 0](./troubleshooting.md#a-service-exits-with-code-0)). The queue-level signal is `job.retries.exhausted`.
- **`/api/version` is not a health check.** It needs a session or token, and it is how the CLI checks it can sign in. It also carries `latest`, the newest release the update check has seen ([Turn off or mirror the update check](./upgrade.md#turn-off-or-mirror-the-update-check)).

**Check** from the host:

```sh
curl -s http://localhost:3000/healthz
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/readyz
```

The first prints `{"ok":true}`; the second prints `200`.

## Follow one push

To trace one push from GitHub's delivery to its brief:

1. **Find the delivery.** Every request the web tier receives gets a fresh `X-Request-Id`, which every line for that request carries as `reqId`, in web and api alike. Webhook lines also carry `deliveryId`, GitHub's `X-GitHub-Delivery`, the id the App's **Advanced → Recent Deliveries** page shows.
2. **Find the enqueue.** When the delivery queues work, the api writes one `generation.enqueue` line with `deliveryId`, `reqId`, `repoId`, `prNumber`, `prId` and `headSha`. A delivery that queues nothing (a close, a stale redelivery, a head a stored brief already covers) writes none. To get a pull request's `prId`, filter `generation.enqueue` by `prNumber`:

   ```logql
   {service="api"} | json | evt = `generation.enqueue` | prNumber = `<pr-number>`
   ```

3. **Follow the worker.** Every worker line for the job carries the same `prId` and `headSha`, ending at `generation.succeeded` with the stored `briefId`. Filter by that pair, never by a delivery: pushes coalesce into one pending job per pull request, so several deliveries can share one job, and a later `generation.enqueue` for the same `prId` replaces the pending job.

`prId` is the instance's internal pull request row id, not the GitHub pull request number. The same id (as `pull_request_id`) and `headSha` sit on the queue row and the `generation` rows, so you can join a log line to the database directly.

With [tracing](#tracing) on, the same story is two linked traces: the delivery's, and the job's, which links back to it.

### Time a comparison in the browser

Record a single switch in the browser performance panel. The User Timing
marks `comparison.view` and `comparison.ready` bracket the first render
and the end of the pending summary state. The first nonempty explanation
for that selection emits `comparison.prose`, including after a marks-only
view. Inspect `prose` on the ready event for initial availability
and `explanation` for the Full brief state visible to this page. A closed
disclosure can be ready before a reviewer reads it. Pair an isolated
`comparison.evidence.open` with `comparison.evidence.ready` to time
supporting rows. Check `complete` before counting a successful lookup.
When the first render already has a current result outside read-only mode,
`comparison.answer` records its ID for comparison with the worker's dispatch
event. Missing IDs on either side leave the match unknown. These marks stay
in the browser and carry no source text.

## Read a failed generation's raw output

When a model's answer fails the brief's schema, or is cut off at its output limit, the worker saves it as `<label>-<time>-<n>.failed.json` in `/app/apps/worker/out` inside the worker container, readable by the worker's user only. A high-level explanation whose reply was read and refused is saved the same way, as `explanation-<attemptId>-<time>-<n>.failed.json`, unless the reply holds one of the instance's secrets. It is text about the pull request's code, with credential-shaped strings redacted. Copy the folder out to read it; with more than one worker, add `--index 2` and so on for each:

```sh
docker compose cp worker:/app/apps/worker/out ./worker-failures
ls ./worker-failures
```

The folder is not a volume, so recreating the container empties it. Each worker deletes its own files once they are seven days old, when it starts and once a day. No setting changes that window.

## Tracing

Tracing is off by default. Set an OTLP/HTTP endpoint in `.env`, and the api, the worker and the web tier each send OpenTelemetry traces to it:

```sh
# .env
OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318
```

Run `docker compose up -d` ([Apply a change](./configuration.md#apply-a-change)). **Check:** each process logs `tracing on` at boot. With no endpoint set, a process loads no OpenTelemetry SDK at all.

Every `OTEL_*` variable MergeBrief reads, with its default and what a bad value does, is in [configuration.md](./configuration.md#logging-and-tracing). Two choices matter here:

- **Leave `OTEL_SERVICE_NAME` unset.** The processes name themselves `mergebrief-web`, `mergebrief-api` and `mergebrief-worker`.
- **Keep vendor keys in a collector.** Compose never passes the OTLP headers to the web tier, so point it at a collector or agent you run beside the stack, as the recipes above do, and let that hold the key.

What each trace covers and what it never records is under [What a trace holds](#what-a-trace-holds).

### Try tracing locally with Jaeger

`docker-compose.tracing.yml` runs a throwaway Jaeger for trying tracing before you pick a backend: the trace viewer on `127.0.0.1:16686` and an OTLP/HTTP receiver on `4318`, with traces kept in memory, so a restart clears them. It sits in the repository, not among a release's files, so fetch it at the tag of the release you run (`1.4.0` is `v1.4.0`):

```sh
curl -fsSLo docker-compose.tracing.yml https://raw.githubusercontent.com/idan91/mergebrief/v1.4.0/docker-compose.tracing.yml
```

Set `OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318` in `.env`, then start the stack with the file merged in. Naming files with `-f` turns off the automatic load of `docker-compose.override.yml`, so add `-f docker-compose.override.yml` when you have one:

```sh
docker compose -f docker-compose.yml -f docker-compose.tracing.yml up -d --wait
```

**Check:** open `http://127.0.0.1:16686`, push to a pull request, and find the `mergebrief-api` and `mergebrief-worker` services in the search form. On a remote server, reach the viewer through an SSH tunnel: `ssh -L 16686:127.0.0.1:16686 <user>@<host>`.

To stop it, remove the endpoint from `.env` and run `docker compose up -d --remove-orphans`.

## Reference

### The log line

```json
{"level":"info","time":1784667468255,"pid":42,"hostname":"3f9c2a1b7d4e","reqId":"7f0b…","evt":"api.access","method":"GET","path":"/api/inbox","status":200,"durationMs":12,"decision":"200","msg":"request"}
```

- **`level`** is a string: `error`, `warn`, `info` or `debug`. `LOG_LEVEL` sets the threshold, `info` by default ([configuration.md](./configuration.md#logging-and-tracing)).
- **`msg`** is a human-readable message. Alert on `evt` and `level`, never on `msg` text.
- **`evt`** is present only on the first-class events below. Everything else (boot and shutdown, queue lifecycle, progress lines) is plain leveled logging.
- **`trace_id` and `span_id`** appear only while tracing is on and the line is written inside a span: the 32- and 16-hex ids, under the OTel log data model's names.
- **Secrets never appear.** Sensitive fields are removed at the logger, not masked: a redacted key is simply absent. Inside `msg` or a serialized `err` or `error` field, three things are masked in place, each with a marker you can search for:
  - a URL-shaped substring becomes `[redacted-url]` (`file://` stack frames are kept);
  - a credential-shaped token, or the value after `password=`, becomes `[redacted-token]`;
  - the values a failed database query bound are cut and the statement stays; a message that only quotes one shows `[redacted-params]`.
- **A failed job's line** carries the first line of its error message and of each cause under it, so a failed query reads as its statement and then the database's reason.
- **Format.** Lines are JSON everywhere except `NODE_ENV=development`, which renders with pino-pretty. The image does not ship pino-pretty, so never set `NODE_ENV=development` on it: the logger cannot start. To read a production log pretty, pipe it through the `pino-pretty` CLI.

### Event vocabulary

These `evt` names are a stable contract: a rename, removal or field change gets a breaking-change entry in [api-changelog.md](../api-changelog.md), and an addition is not breaking.

| `evt` | Level | Process | Key fields | Alert | What it means |
| --- | --- | --- | --- | --- | --- |
| `webhook.verify.fail` | warn | api | `deliveryId`, `reqId` | Sustained rate | A delivery's signature did not match. Raw hits are scanner noise; a sustained rate after a secret rotation means the two sides hold different secrets. |
| `webhook.dispatch.fail` | error | api | `deliveryId`, `reqId`, `err` | Yes | A signed delivery failed to save or queue. |
| `webhook.delivery.duplicate` | debug | api | `deliveryId`, `reqId` | No | A pull request, review, check run or status delivery whose signature was already processed in the last 72 hours was skipped. A manual redelivery of a successful delivery lands here. |
| `job.fail` | error | worker | `prId`, `headSha`, `permanent`, `attempt`, `maxAttempts` | Yes | One attempt of a job failed. |
| `job.retries.exhausted` | error | worker | `prId`, `headSha`, `attempt`, `maxAttempts` | Yes, the worker alert | The queue gave up on the job, or the push spent its claims and its brief ends `failed` as `attempts-exhausted`. From a `sync-entry` job it means the Entry comment may not match the brief's state. |
| `provider.error` | error | worker | `provider`, `kind`, job bindings | `auth` and `provider-spend-limit`: yes. Sustained `provider-transient` or `timeout`: degraded | One attempt's call to the model provider failed; `kind` says how ([below](#provider-error-kinds)). |
| `token.refresh.fail` with `kind` | error | api | `reqId`, `reviewerId`, `kind` | Yes | A session or API token could not rotate its GitHub credentials, for a reason the operator fixes; the session is kept and the request answers 500. `kind` is GitHub's OAuth error token, or `expiration-not-enabled`, when GitHub refused the App's own credentials or settings: fix the App. `kind: seal-failed`: GitHub rotated but the session key could not seal the new pair ([GitHub token refresh fails](./troubleshooting.md#github-token-refresh-fails)). |
| `token.refresh.fail` without `kind` | error | api | `reqId`, `reviewerId` | Sustained rate | Not an App fault. GitHub refused that user's refresh token, so the grant is retired: its sessions end, its API tokens are revoked, and that user signs in again. A crash or lost answer mid-rotation leads here too ([GitHub token refresh fails](./troubleshooting.md#github-token-refresh-fails)). Also logged when an API token expired or was revoked while its request refreshed. |
| `token.decrypt.fail` | error | api | `reqId`, `reviewerId` | Yes | The session key cannot open a stored GitHub token ([what fails and how to recover](./secrets.md#if-the-session-key-changed-or-was-lost)). |
| `connection.seal.fail` | error | api | `reqId`, `connectionType`, `keyRef`, `code` | Yes | An Operator saved a model provider key or a tracker credential and the api could not seal it: the variable `keyRef` names is unset or unusable in the api's environment. The save answered `500 settings-key-unavailable` and stored nothing ([Replace or remove the provider key](./secrets.md#replace-or-remove-the-provider-key)). |
| `connection.check` | info, warn or debug | worker | `connectionType`, `connectionId`, `outcome`, plus `state` on `rejected`, and `reason` and `marked` on `unopened` | `rejected` with `state: failing`, or `unopened` with `marked: true`: yes | The worker checked a saved Connection: a model provider key with its provider, a Notion token, a Jira account or the URL fallback token (`github`), whose pass records the account GitHub names as its owner. `outcome` is `passed` (info: the key is in use; warn when a Jira token can do more than read issues, [A tracker refused its credential](./troubleshooting.md#a-tracker-refused-its-credential)), `rejected` (warn: `state` says whether the new key was deleted, `rejected`, or the key in use was marked `failing`), `unreachable` (warn: the provider never answered and the key in use was left as it is), `unopened` (warn: "a Connection's secret does not open here, so it was not checked"; the worker could not open the key in use, `reason` says why, `host-changed` for a secret saved for another host or `seal` for one that does not open under the settings key in effect, and `marked: true` means the row was marked `failing` with that reason) or `stood-down` (the row was replaced or removed before or during the check). An alert on `rejected` alone misses `unopened`: a settings key that went missing fails every run without a single `rejected` line. |
| `token.refresh.unavailable` | warn | api | `reqId`, `reviewerId`, `refreshTokenPossiblyConsumed` | Sustained rate | GitHub did not answer a token rotation within 10 seconds or answered with an outage, or another refresh held the same grant for over 2 seconds. Sessions and tokens are kept and the request answers 502. `refreshTokenPossiblyConsumed: true` means GitHub may have rotated before the call failed, so a later `token.refresh.fail` for the same reviewer can trace back to it ([GitHub token refresh fails](./troubleshooting.md#github-token-refresh-fails)). |
| `authorization.revoked` | info | api | `deliveryId`, `reqId`, `reviewerId`, `sessions`, `tokens`, `grants` | No | A user revoked the App on github.com, and every session, API token and grant they held here was deleted. |
| `grant.revoke.fail` | warn | api, worker | `reqId` (api only), `grantId`, `code` | Sustained rate | GitHub refused or did not answer a token revoke, so that GitHub token may stay valid until it expires. The revoke follows a sign-out, an API token revoke, the hourly sweep, or a token rotation that found the account no longer allowed on the instance and retired its grant. `code` is `token-delete-failed` (422, 5xx or no answer), or `credential-unreadable` when the session key cannot open the stored token or the worker runs without `SESSION_KEY_V1`. A 404 is not logged: GitHub answers it for a token it already invalidated and for a wrong client secret, so a drifted secret shows as `token.refresh.fail` instead. |
| `audit.fail` | error | api | `reqId`, `operation`, `err` | Yes | The action completed but its audit row was not written ([An audit row is missing](./troubleshooting.md#an-audit-row-is-missing)). |
| `spend.cap.trip` | warn | worker | `repo`, `prId`, `headSha`, `cap`, `dayUtc`, plus `needed` and `left` for a large run | Sustained rate | The daily cap is working as configured, but an instance stuck at it produces no briefs until 00:00 UTC. |
| `generation.enqueue` | info | api | `deliveryId`, `reqId`, `repoId`, `prNumber`, `prId`, `headSha` | No | A delivery added or replaced the pull request's job. The line that joins a delivery to the worker's `prId` and `headSha`. |
| `generation.start` | info | worker | `prId`, `headSha`, `waitMs`, `attempt` | No | A run started; `waitMs` is how long it queued. |
| `generation.complete` | info | worker | `kind`, `outcome`, `durationMs` | No | One model call finished; nothing else records how long a generation took. `outcome` is `succeeded`, `failed`, or `skipped` for a delta call cut at its output cap that stored a skip record. |
| `generation.succeeded` | info | worker | `prId`, `headSha`, `prNumber`, `briefId` | No | The run finished; `briefId` is the brief it stored. |
| `generation.hold` | info | worker | `prId`, `headSha`, `kinds` | No | A trigger condition held the push before any claim; `kinds` lists the unmet condition kinds. It spends nothing and generates once its conditions pass, or on a Generate click. |
| `comparison.stage` | info | worker | `kind`, `stage`, `probe`, `checkpoints`, `briefId`, `runId`, `attempt`, `merged`, `source`, `elapsedMs`, `visibleByMs`, `generatorInvocations`, `invocationId`, `spanId`, `automatic`, `availability`, `permittedResultId` | No | Comparison decision, dispatch or completion. Times start at input preparation. Fresh runs record an upper bound on database visibility from write acknowledgement, the hold and explicit opening. Stored retries omit it. Generator invocations are cumulative within the invocation ID and exclude internal retries. Provider stages measure gate attempts. Transport stages count each API HTTP send, response or error, including SDK retries. Missing provider stages leave the send count unknown. Only a current result already verified by the comparison reader supplies its ID at dispatch. Other paths remain unknown. A settled automatic attempt can have failed. A ratio probe with unknown input size stays outside eligibility estimates. |
| `explanation.enqueue` | info | worker | `prId`, `headSha`, `attemptId`, `disposition` | No | Automatic mode asked for a high-level explanation of a brief. `disposition` is `queued` for a new request, `joined` for one already in progress, or `reused` for a stored answer, this revision's or an earlier one's whose request was the same. |
| `explanation.skip` | info; warn when `reason` is `budget` | worker | `reason`, plus `prId` and `headSha` before queueing or `attemptId` after | Sustained rate of `budget` | No explanation was generated. `budget` means the daily cap had no run left before an automatic one was queued, or fewer than the explanation needs as a waiting one was about to be sent. The other reasons after queueing name the check that stopped it, and nothing was charged: `denied`, `pull-request-unavailable`, `access-check-failed` when the check of the reader's access and the pull request broke off with an error, `provider-unavailable`, `connection-unavailable`, `subscription-unavailable`, `settings-changed`, `disabled`, `changed`, `cancelled`, `input-count` when the provider gave no count, or `input-limit` when it counted more input than one call may hold. A pull request that can no longer be prepared logs the reason an estimate would give. `custom-address` means `generator.baseUrl` is set for the provider explanations use ([generators.md](./generators.md#route-through-a-gateway-or-your-own-server)). |
| `explanation.retry` | info | worker | `attemptId`, `prId`, `headSha`, `cause`, `sent` | No | One call of a high-level explanation is worth making again. `cause` is `title` when the answer left out the change the pull request's title names, or quoted code for it that could not be verified. For a pull request explained in parts it is `part` when the call for one part failed, or `join` when the call that joins the parts did. `sent` is `true` when one more run was counted for the second call, and `false` when none was, because the daily cap had none left or the time ran out while it was checked. When a call for a part or the joining call then comes too late to go out, its run is given back and no second line is written. No line is written when a second call was ruled out earlier: the settings or the Connection changed, or too little time was left. |
| `explanation.partial` | warn | worker | `attemptId`, `prId`, `headSha`, `parts`, `failed` | Sustained rate | A pull request was read in `parts` parts and `failed` of them gave no usable answer, the second try included. The explanation was stored and names what it leaves out. |
| `explanation.enqueue.fail` | warn | worker | `prId`, `headSha`, `error` | Sustained rate | An automatic explanation could not be queued, usually because a GitHub read failed. The brief is stored and unaffected, and a reviewer can still ask for the explanation. |
| `artifact.check.fail` | warn | worker | `kind`, `issueCount`, `firstPath`, job bindings | Sustained rate | A generated brief, delta brief or revision narrative failed its stored-shape check and was written anyway. `kind` takes the same values as on `generation.complete`; no body content rides the line ([A brief failed its write check](./troubleshooting.md#a-brief-failed-its-write-check)). |
| `explanation.run.fail` | warn | worker | `prId`, `headSha`, `attemptId`, `error` | Sustained rate | An automatic explanation stopped before its result was stored, usually because the database was unreachable. `error` ends with the reason the database gave. The brief opened without it, and a reviewer can ask for one. |
| `explanation.step.fail` | warn | worker | `attemptId`, `prId`, `headSha`, `step`, `error` | Sustained rate | An unexpected error, such as a lost database connection, broke off one step of a high-level explanation. `step` is `prepare` while the request was rebuilt, `access-check`, `answer` from the opening of the provider's Connection to the finished answer, `second-call` while one was decided on and its run counted, or `release-run` when the run of a call that was never sent could not be given back, so it still counts against the daily cap. The explanation may still succeed: when it does not, `explanation.skip` or `explanation.fail` follows. `error` is the reason. For a fault in MergeBrief's own code it is only the error's class and its place in the code, since the message can quote the model's reply. |
| `explanation.fail` | warn | worker | `attemptId`, `prId`, `headSha`, `reason`, `dispatch` | Sustained rate | A high-level explanation started its run and ended without an answer. `reason` is the exact one ([below](#high-level-explanation-failures)); the browser and the CLI show a broader one. The line never carries the reply. |
| `generator.tool-access` | warn | worker | `provider` | No | Once at boot when the generator is `codex` or `cursor`, naming what that CLI can still reach ([generators.md](./generators.md#what-stays-open)). |
| `generator.plain-http` | warn | worker | `host` | No | Once at boot when `generator.baseUrl` is plain `http://` to a host other than the worker's own, so the API key and the code travel unencrypted. |
| `update.available` | info; warn when `security` | api | `current`, `latest`, `breaking`, `security`, `releaseNotesUrl` | When `security` is true | Once when `latest` is first newer than the running version, and once at boot while behind. |
| `update.check.fail` | info on the first failure after boot, debug after | api | `err` | No | The network blocks github.com or the release file is malformed; `/api/version` carries no fresh `checkedAt`. |
| `db.version.upgrade` | info | api, worker | `from`, `to` | No | The one-row `instance_version` table moved forward at boot. |
| `db.version.ahead` | warn | api, worker | `db`, `running` | Yes | An older process booted under a database a newer one last recorded: a rollback. It keeps running. |
| `api.access` | info; debug for a 2xx `GET /api/version` | api | `method`, `path`, `status`, `durationMs`, `decision`, `operation`, `repoId`, `reviewerId`, `reqId` | No | The access log: one line per request, numeric ids only, never a token or cookie. |

On `api.access`, `decision` is the auth gate's outcome and `status` is what the handler returned; they differ when a handler fails after the gate allowed the request. `operation` names the product operation the request reached, and joins the line to the audit row that request wrote. The browser polls `GET /api/version` once a minute per visible tab, which is why its 2xx lines are `debug`.

### Provider error kinds

`provider.error` carries `kind`, never the HTTP status: key alerts on `kind`. A push that retries logs one line per failed attempt. What the brief page then shows for each is in [A brief failed](./troubleshooting.md#a-brief-failed).

| `kind` | What failed |
| --- | --- |
| `auth` | The provider refused the key (401 or 403). |
| `provider-spend-limit` | The provider account reached a spend limit. |
| `config` | The provider refused the request or the model (400 or 404), or answered with a redirect, which is never followed. |
| `cli-missing` | A CLI provider's command is not installed in the worker. |
| `provider-transient` | A 408, 429 or 5xx, or a failed connection, after the provider SDK's own retries. On an API provider, an overload (503 or 529) or a refused connection was also sent again for up to 40 seconds. |
| `timeout` | The call ran past its time limit. |
| `schema-floor` | The answer failed the brief's schema after salvage and one feedback retry. |
| `refusal` | The model declined to answer. |
| `output-cut` | The answer reached its output token cap. |
| `opaque` | Anything the adapter could not classify. |

### High-level explanation failures

`explanation.fail` carries `reason`. These say the reply was refused. The attempt's row (`explanation_attempt.failure`) holds the same word, and [the reply is kept](#read-a-failed-generations-raw-output) except where the table says not:

| `reason` | What failed |
| --- | --- |
| `no-json` | The reply held no complete JSON answer. |
| `no-headline` | The answer had no usable headline. |
| `no-outcomes` | The answer had no outcome with both a title and an explanation. For a pull request explained in parts, also when the last call put too few of the changes into areas. |
| `no-verified-passage` | No outcome pointed at code that could be checked against the diff. |
| `reply-too-long` | The reply was over 65,536 characters. |
| `invalid-packet` | The text sent to the model no longer matched the diff it was built from. |
| `unstorable-answer`, `wrong-revision` | The database refused the finished answer. This is a bug in MergeBrief, and the reply is not kept. |

These say the run itself failed. No reply is kept, and the row holds the broader `provider`, `timeout` or `unavailable`, except for `denied`:

| `reason` | What failed |
| --- | --- |
| `invalid-response` | The provider answered in a shape MergeBrief does not read, or cut the reply off at its output limit. |
| `limit-exceeded` | The answer used more output tokens than were reserved for it. Also when a request over the input limit was held back: one to OpenRouter, or the last call for a pull request explained in parts. |
| `http`, `transport`, `response-too-large` | The provider refused the call, its rate limit did not clear in time, the connection failed, or the response was too large to read. |
| `output-secret` | The reply held one of the instance's secrets. |
| `invalid-request`, `unavailable`, `cancelled`, `timeout` | The call or a check after it could not be made, was stopped, ran past its time limit, or had too little of it left to be sent. |
| `denied` | The reader who asked, or the pull request itself, lost access before the answer was saved. |

### What a trace holds

- **One trace per web request.** It starts at the web tier, continuing a `traceparent` your reverse proxy sends, and follows the proxied call and every page render's reads into the api, down to each Postgres query.
- **One trace per job.** A worker job opens its own trace (`process generate`, `process recover-generation`, `process generate-large`, `process recover-generation-large`, `process sync-entry`, the scheduled sweeps and `process reconcile-webhook-deliveries`) with the job's queries and its calls to GitHub and the model provider. It links to the trace that queued it: a delivery, a request such as a regenerate, or the job that re-queued it. Scheduled tasks start unlinked. It is a link, not a parent, because a later push replaces a queued job and one job may serve several deliveries.
- **Not traced:** `/healthz`, `/readyz`, the web tier's static assets, and background calls outside any request or job.
- **Redacted:** URL query strings (the sign-in callback carries its code there), and the user agent and client address the HTTP instrumentation reads from headers.
- **Never recorded:** any request header but the host, cookies, SQL parameter values, and the text of a job's error. A failed query's span keeps Postgres's error message, which can quote a value.

The web tier decides its own sampling: it continues a caller's trace id but ignores the caller's sampled flag. Under a ratio sampler that trace id still steers the decision, so a client can push its own requests in or out of the sample; that costs you volume, never data.

Named spans mark the business steps, so a trace reads as the flow and a monitor can key on a step. The names below are stable: a rename is a breaking change, the same as an `evt` name. Their attributes are ids, counts and decision tokens, never content.

| Span | Process | What it covers | Attributes |
| --- | --- | --- | --- |
| `<METHOD> <route>` | api | The request, named by its matched route, such as `POST /api/webhooks/github` | `http.route` |
| `<METHOD> /api/*`, `<METHOD> /*` | web | A proxied call, a page render | `http.route` |
| `<operation id>` | api | One product operation, such as `read-brief` or `confirm-review`, with its gate and handler | `mergebrief.operation` |
| `webhook.verify` | api | The delivery's signature check | `mergebrief.verified` |
| `webhook.dispatch` | api | The event's writes | `mergebrief.webhook.kind`, `mergebrief.webhook.action` |
| `generation.trigger` | api | The ingest transaction and its enqueue | `mergebrief.applied`, `mergebrief.queued`, `mergebrief.covered_by_brief`, `mergebrief.pr_id` |
| `authz.session` | api | The cookie or token lookup | `mergebrief.credential` |
| `authz.repo` | api | The repository access check | `mergebrief.cache_hit` |
| `authz.installation` | api | Which installation holds the repository | |
| `pr.load` | api | The pull request row an operation reads | `mergebrief.found` |
| `github.publish_review`, `github.publish_comment` | api | A review or comment written to GitHub | `mergebrief.drafts` |
| `generation.open` | worker | The run's guards and first GitHub read | `mergebrief.opened` |
| `generation.decide` | worker | The run's decision | `mergebrief.decision` |
| `generation.claim` | worker | The daily-cap claim | `mergebrief.claim` |
| `generation.inputs` | worker | The files, diff and config | |
| `brief.generate` | worker | The brief | |
| `explanation.wait` | worker | The wait for the brief's high-level explanation; near zero when none comes with it | |
| `entry.ready` | worker | The ready Entry comment | |
| `generation.revision` | worker | Revision marks and narrative | |
| `generation.deltas` | worker | The checkpoint deltas | `mergebrief.deltas_written` |
| `generation.finish` | worker | The settled row | |
| `chat <model>` | worker | One generation, its provider retries summed | `gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.usage.cache_read.input_tokens`, `mergebrief.generation.kind`, `mergebrief.generation.effort`, `mergebrief.provider_requests` |
| `<store>.<method>` | api, worker | One persistence call, such as `briefs.listForPullRequest`; its queries nest under it | |

A `<store>.<method>` span is named for the method a caller reached and changes when that method is renamed, so it is outside the stable contract: key a monitor on a business-step name instead.

Token counts come from the provider's own accounting; codex reports none, and a CLI provider reports one total per run. With tracing on, an OpenAI-compatible provider is asked to include usage in its stream, and asked again without it if it rejects the option.

### Log rotation

Compose sets the `json-file` driver on every service with `max-size: 10m` and `max-file: 3`, about 30 MB per service. If you ship logs off the host, that is still your local buffer: size it to cover your shipper being down for as long as you care about.
