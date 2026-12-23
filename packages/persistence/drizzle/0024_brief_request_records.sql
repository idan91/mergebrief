-- Gives each brief saved before explanations the request record a new brief is
-- saved with. The version is a hash of the same JSON text the store hashes, and
-- to_json escapes a string as JSON.stringify does.
--
-- The store counts UTF-16 units, where a character past U+FFFF takes two.
--
-- Each OFFSET 0 keeps Postgres from merging the steps, which would parse every
-- body again for each use of its text.
INSERT INTO "combined_observation"
  ("installation_id", "pull_request_id", "brief_id", "source_key", "source_version", "body", "created_at")
SELECT
  "installation_id",
  "pull_request_id",
  "id",
  'request',
  encode(sha256(convert_to(
    '{"reference":"request","text":' || to_json("text")::text || ',"limited":false}',
    'UTF8'
  )), 'hex'),
  '{"kind":"request","reference":"request","text":'
    || to_json(CASE WHEN "limited" THEN left("text", greatest(32768 - "wide", 16384)) ELSE "text" END)::text
    || ',"limited":' || "limited"::text || '}',
  "created_at"
FROM (
  SELECT *, length("text") + "wide" > 32768 AS "limited"
  FROM (
    SELECT
      *,
      length(regexp_replace("text", '[^\U00010000-\U0010FFFF]+', '', 'g')) AS "wide"
    FROM (
      SELECT
        "installation_id",
        "pull_request_id",
        "id",
        "created_at",
        ("pr" ->> 'title') || E'\n' || ("pr" ->> 'description') AS "text"
      FROM (
        SELECT
          "installation_id",
          "pull_request_id",
          "id",
          "created_at",
          "body"::jsonb -> 'pr' AS "pr"
        FROM "brief"
        OFFSET 0
      ) AS "parsed"
      WHERE jsonb_typeof("pr" -> 'title') = 'string'
        AND jsonb_typeof("pr" -> 'description') = 'string'
      OFFSET 0
    ) AS "request"
    OFFSET 0
  ) AS "measured"
) AS "record"
ON CONFLICT DO NOTHING;
