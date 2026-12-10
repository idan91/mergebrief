CREATE TABLE "settings_passphrase_lock" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"wrong_tries" integer DEFAULT 0 NOT NULL,
	"window_started_at" timestamp with time zone,
	"locked_until" timestamp with time zone,
	CONSTRAINT "settings_passphrase_lock_single_row" CHECK ("settings_passphrase_lock"."id"),
	CONSTRAINT "settings_passphrase_lock_wrong_tries_check" CHECK ("settings_passphrase_lock"."wrong_tries" >= 0)
);
