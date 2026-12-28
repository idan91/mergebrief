-- Lays the choices of a saved explanation's visual side by side: kind `states`, which
-- showed one choice at a time, becomes a `table` with a column per choice. A line that a
-- choice did not have reads "-". Only the visual's own text is replaced in the body.
DO $$
DECLARE
	"saved" record;
BEGIN
	FOR "saved" IN
		SELECT "result"."id", "outcome"."value" -> 'visual' AS "visual"
		FROM "explanation_result" AS "result"
		CROSS JOIN LATERAL json_array_elements(
			-- The json functions stop on an escaped NUL or half surrogate pair, so such a body stays as it is.
			CASE WHEN "result"."body" ~ '"kind"\s*:\s*"states"'
				AND "result"."body" !~ '(^|[^\\])(\\\\)*\\(u0000|u[dD][89a-fA-F])'
			THEN "result"."body"::json #> '{answer,outcomes}' END
		) AS "outcome" ("value")
		WHERE "outcome"."value" #>> '{visual,kind}' = 'states'
	LOOP
		UPDATE "explanation_result" SET "body" = replace("body", "saved"."visual"::text, (
			WITH "choice" AS (
				SELECT "value", "position"
				FROM json_array_elements("saved"."visual" -> 'states') WITH ORDINALITY AS "listed" ("value", "position")
			), "line" AS (
				SELECT "choice"."position" AS "choice", "row"."position", "row"."value" ->> 'label' AS "label", "row"."value" ->> 'result' AS "result"
				FROM "choice" CROSS JOIN LATERAL json_array_elements("choice"."value" -> 'rows') WITH ORDINALITY AS "row" ("value", "position")
				UNION ALL
				SELECT "position", 100, 'Note', "value" ->> 'note' FROM "choice" WHERE "value" ->> 'note' IS NOT NULL
			), "case" AS (
				SELECT "label", min("position" * 10 + "choice") AS "position" FROM "line" GROUP BY "label"
			)
			SELECT json_build_object(
				'kind', 'table',
				'caption', "saved"."visual" -> 'caption',
				'columns', to_json(ARRAY['Case'] || ARRAY(SELECT "value" ->> 'label' FROM "choice" ORDER BY "position")),
				'rows', (
					SELECT json_agg(ARRAY["case"."label"] || ARRAY(
						SELECT coalesce((
							SELECT "line"."result" FROM "line"
							WHERE "line"."choice" = "choice"."position" AND "line"."label" = "case"."label"
							ORDER BY "line"."position" LIMIT 1
						), '-')
						FROM "choice" ORDER BY "choice"."position"
					) ORDER BY "case"."position")
					FROM "case"
				)
			)::text
		)) WHERE "id" = "saved"."id";
	END LOOP;
END $$;
