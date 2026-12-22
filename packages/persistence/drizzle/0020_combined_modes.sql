-- The stored explanation policy becomes one mode and a list of repository ids.
-- It never allows more than the old policy did, and is off wherever that is
-- unsure.
--
-- Price: an old request ran only with a tariff, or on a subscription whose
-- missing price was accepted. A policy that followed the brief generator also
-- needed the generator to be on the priced model, or on such a subscription.
--
-- Daily limits: a zero stopped every request, except in a policy that used only
-- the shared budget. A zero cost limit counted when there was a tariff, and
-- always in a policy saved before the shared budget existed.
--
-- Repositories: a listed one that was hidden, could request nothing or had a
-- zero limit of its own leaves the list. The new shape cannot except one
-- repository from "all", so such a policy keeps its listed repositories only,
-- and is off when none remain.
WITH "setting" AS (
  SELECT
    "key",
    CASE WHEN pg_input_is_valid("value", 'jsonb') THEN "value"::jsonb END AS "stored"
  FROM "instance_setting"
  WHERE "key" IN ('combined-policy', 'generator')
), "generator" AS (
  SELECT
    "stored" ->> 'provider' AS "provider",
    coalesce(
      "stored" ->> 'model',
      CASE "stored" ->> 'provider' WHEN 'anthropic' THEN 'claude-opus-5-5' END
    ) AS "model"
  FROM "setting"
  WHERE "key" = 'generator'
    AND CASE WHEN jsonb_typeof("stored") = 'object'
      THEN "stored" - ARRAY['provider', 'model', 'effort'] = '{}'::jsonb
        AND coalesce("stored" -> 'effort', '"medium"') IN ('"low"', '"medium"', '"high"')
        AND jsonb_typeof(coalesce("stored" -> 'model', '"default"')) = 'string'
        AND coalesce("stored" ->> 'model', 'default') ~ '^[a-zA-Z0-9][a-zA-Z0-9._:/@+[\]-]{0,255}$'
      ELSE false
    END
), "old" AS (
  SELECT
    "key",
    "stored" AS "policy",
    "stored" @> '{"useGenerator": true}' AS "follows_generator",
    "stored" ? 'tariff' AS "has_tariff",
    "stored" @> '{"allowUnpricedSubscription": true}' AS "accepts_unpriced",
    "stored" #>> '{route,provider}' AS "provider",
    "stored" #>> '{route,model}' AS "model",
    ("stored" ? 'tariff') OR NOT ("stored" ? 'useSharedBudget') AS "limits_cost",
    ARRAY['claude-code', 'codex', 'cursor'] AS "subscriptions"
  FROM "setting"
  WHERE "key" = 'combined-policy' AND "stored" ? 'display'
), "judged" AS (
  SELECT
    "old"."key",
    "old"."policy",
    "old"."follows_generator",
    coalesce(("old"."policy" ->> 'allRepositories')::boolean, false) AS "all_repositories",
    ("old"."policy" ->> 'display')::boolean
      AND (("old"."policy" ->> 'initial')::boolean OR ("old"."policy" ->> 'updates')::boolean) AS "enabled",
    CASE
      WHEN "old"."follows_generator" THEN EXISTS (
        SELECT FROM "generator"
        WHERE CASE WHEN "generator"."provider" = ANY ("old"."subscriptions")
          THEN "old"."provider" = ANY ("old"."subscriptions")
            AND "old"."accepts_unpriced"
            AND NOT "old"."has_tariff"
          ELSE "old"."has_tariff"
            AND "generator"."provider" = "old"."provider"
            AND "generator"."model" = "old"."model"
        END
      )
      WHEN "old"."provider" = ANY ("old"."subscriptions") THEN "old"."accepts_unpriced"
      ELSE "old"."has_tariff"
    END AS "priced",
    "old"."policy" @> '{"useSharedBudget": true}'
      OR NOT (
        "old"."policy" @? '$.daily.* ? (@.runs == 0 || @.tokens == 0)'
        OR ("old"."limits_cost" AND "old"."policy" @? '$.daily.* ? (@.micros == 0)')
      ) AS "has_budget",
    "listed"."repositories",
    "listed"."has_exception"
  FROM "old"
  CROSS JOIN LATERAL (
    SELECT
      coalesce(jsonb_agg("entry"."repo" -> 'repoId' ORDER BY "entry"."position") FILTER (WHERE "entry"."allowed"), '[]'::jsonb) AS "repositories",
      coalesce(bool_or(NOT "entry"."allowed"), false) AS "has_exception"
    FROM (
      SELECT
        "repo",
        "position",
        coalesce(("repo" ->> 'display')::boolean, true)
          AND NOT "repo" @? '$.daily ? (@.runs == 0 || @.tokens == 0)'
          AND NOT ("old"."limits_cost" AND "repo" @? '$.daily ? (@.micros == 0)')
          AND (
            (("old"."policy" ->> 'initial')::boolean AND coalesce(("repo" ->> 'initial')::boolean, true))
            OR (("old"."policy" ->> 'updates')::boolean AND coalesce(("repo" ->> 'updates')::boolean, true))
            OR NOT (("old"."policy" ->> 'initial')::boolean OR ("old"."policy" ->> 'updates')::boolean)
          ) AS "allowed"
      FROM jsonb_array_elements("old"."policy" -> 'repositories') WITH ORDINALITY AS "element" ("repo", "position")
    ) AS "entry"
  ) AS "listed"
)
UPDATE "instance_setting"
SET "value" = (
  jsonb_build_object(
    'mode', CASE
      WHEN "judged"."has_exception" AND "judged"."repositories" = '[]'::jsonb THEN 'off'
      WHEN "judged"."enabled" AND "judged"."priced" AND "judged"."has_budget" THEN 'on-demand'
      ELSE 'off'
    END,
    'allRepositories', "judged"."all_repositories" AND NOT "judged"."has_exception",
    'repositories', "judged"."repositories"
  )
  || CASE
    WHEN "judged"."follows_generator" THEN '{}'::jsonb
    ELSE jsonb_build_object('route', "judged"."policy" -> 'route')
  END
)::text
FROM "judged"
WHERE "instance_setting"."key" = "judged"."key";
--> statement-breakpoint
-- A stored request loses its reserved price and its kind, and names the one
-- route the first requests used without saying so. The text is edited in place
-- because the request key below hashes it in its written order.
UPDATE "combined_attempt"
SET "inputs" = regexp_replace(
  regexp_replace("inputs", ',"reservedMicros":[0-9]+', ''),
  ',"update":(true|false)', ''
)
WHERE "inputs"::jsonb -> 'inputs' ? 'update';
--> statement-breakpoint
UPDATE "combined_attempt"
SET "inputs" = regexp_replace(
  "inputs",
  '("settingsRevision":"[0-9]+")',
  '\1,"route":{"provider":"openai","model":"gpt-6.3-astra","effort":"medium"}'
)
WHERE NOT "inputs"::jsonb -> 'inputs' ? 'route';
--> statement-breakpoint
-- The key identifies equivalent requests and is checked on every read, so it is
-- derived again from the edited request. A request with no list of sources
-- could never be read, so it keeps its key.
UPDATE "combined_attempt"
SET "request_key" = encode(sha256(convert_to(
  '{"version":1,"installationId":"' || coalesce("combined_attempt"."installation_id"::text, 'null')
  || '","ownerUserId":"' || coalesce("pull_request"."owner_user_id"::text, 'null')
  || '","pullRequestId":"' || "combined_attempt"."pull_request_id"
  || '","briefId":"' || "combined_attempt"."brief_id"
  || '","inputs":' || regexp_replace(
    ("combined_attempt"."inputs"::json -> 'inputs')::text,
    ',"sources":\[.*$',
    ''
  )
  || ',"sources":[' || (
    SELECT string_agg(to_json("listed"."source"::text)::text, ',' ORDER BY "listed"."source"::text COLLATE "C")
    FROM json_array_elements("combined_attempt"."inputs"::json -> 'inputs' -> 'sources') AS "listed" ("source")
  ) || ']}}',
  'UTF8'
)), 'hex')
FROM "pull_request"
WHERE "pull_request"."id" = "combined_attempt"."pull_request_id"
  AND json_typeof("combined_attempt"."inputs"::json #> '{inputs,sources}') = 'array';
