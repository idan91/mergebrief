-- Moves saved changes from version 1 to version 2: the choice goes, and everything
-- else stays as stored. Cleared rows move too, so each still refuses a late creation.
-- Quotes inside a note are stored escaped, so no note can match the pattern. A text
-- replace also takes the escaped NUL that the json functions stop on.
UPDATE "review_plan" SET
	"body_version" = 2,
	"body" = regexp_replace("body", ',"choice":"(revisit|enough-for-now)"', '')
WHERE "body_version" = 1;
