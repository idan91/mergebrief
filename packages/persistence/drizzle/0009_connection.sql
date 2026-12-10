CREATE TABLE "connection" (
	"id" uuid PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"host" text NOT NULL,
	"state" text NOT NULL,
	"sealed_secret" text,
	"key_ref" text NOT NULL,
	"last_four" text NOT NULL,
	"set_by" bigint,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_check_at" timestamp with time zone,
	"last_check_error" text,
	"retired_at" timestamp with time zone,
	CONSTRAINT "connection_type_check" CHECK ("connection"."type" in ('anthropic', 'openai', 'openrouter')),
	CONSTRAINT "connection_state_check" CHECK ("connection"."state" in ('pending', 'active', 'failing', 'retired', 'rejected')),
	CONSTRAINT "connection_host_check" CHECK ("connection"."host" <> ''),
	CONSTRAINT "connection_key_ref_check" CHECK ("connection"."key_ref" <> ''),
	CONSTRAINT "connection_last_four_check" CHECK (char_length("connection"."last_four") <= 4),
	CONSTRAINT "connection_sealed_secret_check" CHECK (("connection"."state" = 'rejected') = ("connection"."sealed_secret" is null)),
	CONSTRAINT "connection_retired_at_check" CHECK (("connection"."state" = 'retired') = ("connection"."retired_at" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "connection_pending_type_key" ON "connection" USING btree ("type") WHERE "connection"."state" in ('pending');--> statement-breakpoint
CREATE UNIQUE INDEX "connection_live_type_key" ON "connection" USING btree ("type") WHERE "connection"."state" in ('active', 'failing');--> statement-breakpoint
CREATE UNIQUE INDEX "connection_rejected_type_key" ON "connection" USING btree ("type") WHERE "connection"."state" in ('rejected');