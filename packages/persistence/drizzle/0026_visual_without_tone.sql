-- Takes `tone` off every row and step of a saved explanation's visual. The key is matched
-- in the text as stored, always after a comma. A quote inside a value is escaped there,
-- so words that only look like the key stay.
UPDATE "combined_result" SET
	"body" = regexp_replace("body", ',\s*"tone"\s*:\s*"(positive|negative|neutral)"', '', 'g')
WHERE "body" ~ ',\s*"tone"\s*:\s*"(positive|negative|neutral)"';
