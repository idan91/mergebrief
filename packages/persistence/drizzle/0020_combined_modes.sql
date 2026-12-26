-- The stored explanation policy becomes one mode and a list of repository ids.
-- It is off until an Operator turns it on again in settings.
--
-- The new shape cannot except one repository from "all" or limit one of them.
-- A repository with a restriction of its own leaves the list, and a policy for
-- all repositories that held one keeps its listed repositories only.
UPDATE "instance_setting"
SET "value" = (
  SELECT (
    jsonb_build_object(
      'mode', 'off',
      'allRepositories', "value"::jsonb @> '{"allRepositories": true}'
        AND NOT coalesce(bool_or("listed"."restricted"), false),
      'repositories', coalesce(
        jsonb_agg("listed"."repo" -> 'repoId' ORDER BY "listed"."position")
          FILTER (WHERE NOT "listed"."restricted"),
        '[]'::jsonb
      )
    )
    || CASE
      WHEN "value"::jsonb @> '{"useGenerator": true}' THEN '{}'::jsonb
      ELSE jsonb_build_object('route', "value"::jsonb -> 'route')
    END
  )::text
  FROM (
    SELECT
      "repo",
      "position",
      "repo" @> '{"display": false}'
        OR "repo" @> '{"initial": false}'
        OR "repo" @> '{"updates": false}'
        OR "repo" ?| ARRAY['daily', 'limits'] AS "restricted"
    FROM jsonb_array_elements("value"::jsonb -> 'repositories')
      WITH ORDINALITY AS "element" ("repo", "position")
  ) AS "listed"
)
WHERE CASE WHEN "key" = 'combined-policy' THEN "value"::jsonb ? 'display' END;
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
