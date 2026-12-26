-- Moves saved explanations from version 1 to version 2: `lead` becomes `headline`,
-- its first sentence, and `summary`, the rest. An outcome's `table`, headings first,
-- becomes a captioned `visual`. The json type keeps key order and every other value as stored.
UPDATE "combined_result" SET
	"body_version" = 2,
	"body" = (
		SELECT json_object_agg("field"."key", CASE "field"."key" WHEN 'answer' THEN (
			SELECT json_build_object(
				'headline', "split"."headline",
				'summary', ltrim(substr("split"."lead", length("split"."headline") + 1)),
				'outcomes', (
					SELECT json_agg((
						SELECT json_object_agg(
							CASE "part"."key" WHEN 'table' THEN 'visual' ELSE "part"."key" END,
							CASE "part"."key" WHEN 'table' THEN json_build_object(
								'kind', 'table',
								'caption', "outcome"."value" -> 'title',
								'columns', "part"."value" -> 0,
								'rows', (
									SELECT json_agg("line"."value" ORDER BY "line"."position")
									FROM json_array_elements("part"."value") WITH ORDINALITY AS "line" ("value", "position")
									WHERE "line"."position" > 1
								)
							) ELSE "part"."value" END
							ORDER BY "part"."position"
						)
						FROM json_each("outcome"."value") WITH ORDINALITY AS "part" ("key", "value", "position")
					) ORDER BY "outcome"."position")
					FROM json_array_elements("field"."value" -> 'outcomes') WITH ORDINALITY AS "outcome" ("value", "position")
				)
			)
			FROM (
				SELECT "lead", coalesce(substring("lead" from '^.*?[.!?](?=\s|$)'), "lead") AS "headline"
				FROM (SELECT btrim(regexp_replace("field"."value" ->> 'lead', '\s+', ' ', 'g')) AS "lead") AS "source"
			) AS "split"
		) ELSE "field"."value" END ORDER BY "field"."position")::text
		FROM json_each("combined_result"."body"::json) WITH ORDINALITY AS "field" ("key", "value", "position")
	)
WHERE "body_version" = 1
	-- The json functions stop on an escaped NUL or half surrogate pair, so such a body stays as it is.
	AND CASE WHEN "body" ~ '(^|[^\\])(\\\\)*\\(u0000|u[dD][89a-fA-F])' THEN false
		ELSE json_typeof("body"::json #> '{answer,lead}') = 'string'
			AND json_typeof("body"::json #> '{answer,outcomes}') = 'array'
	END;
