-- The stored explanation policy becomes one mode and a list of repository ids.
-- A listed repository that was hidden, or could request nothing, leaves the
-- list. The new shape cannot except one repository from "all", so such a policy
-- keeps its listed repositories only, and is off when none remain.
WITH "old" AS (
  SELECT "key", "value"::jsonb AS "policy"
  FROM "instance_setting"
  WHERE "key" = 'combined-policy' AND "value"::jsonb ? 'display'
), "judged" AS (
  SELECT
    "old"."key",
    "old"."policy",
    coalesce(("old"."policy" ->> 'allRepositories')::boolean, false) AS "all_repositories",
    ("old"."policy" ->> 'display')::boolean
      AND (("old"."policy" ->> 'initial')::boolean OR ("old"."policy" ->> 'updates')::boolean) AS "enabled",
    coalesce(jsonb_agg("entry"."repo" -> 'repoId' ORDER BY "entry"."position") FILTER (WHERE "entry"."allowed"), '[]'::jsonb) AS "repositories",
    coalesce(bool_or(NOT "entry"."allowed"), false) AS "has_exception"
  FROM "old"
  LEFT JOIN LATERAL (
    SELECT
      "repo",
      "position",
      coalesce(("repo" ->> 'display')::boolean, true)
        AND (
          (("old"."policy" ->> 'initial')::boolean AND coalesce(("repo" ->> 'initial')::boolean, true))
          OR (("old"."policy" ->> 'updates')::boolean AND coalesce(("repo" ->> 'updates')::boolean, true))
          OR NOT (("old"."policy" ->> 'initial')::boolean OR ("old"."policy" ->> 'updates')::boolean)
        ) AS "allowed"
    FROM jsonb_array_elements("old"."policy" -> 'repositories') WITH ORDINALITY AS "listed" ("repo", "position")
  ) AS "entry" ON true
  GROUP BY "old"."key", "old"."policy"
)
UPDATE "instance_setting"
SET "value" = (
  jsonb_build_object(
    'mode', CASE
      WHEN NOT "judged"."enabled" THEN 'off'
      WHEN "judged"."has_exception" AND "judged"."repositories" = '[]'::jsonb THEN 'off'
      ELSE 'on-demand'
    END,
    'allRepositories', "judged"."all_repositories" AND NOT "judged"."has_exception",
    'repositories', "judged"."repositories"
  )
  || CASE
    WHEN coalesce(("judged"."policy" ->> 'useGenerator')::boolean, false) THEN '{}'::jsonb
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
