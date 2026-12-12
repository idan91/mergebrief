CREATE TABLE "instance_revision" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"revision" bigint NOT NULL,
	CONSTRAINT "instance_revision_single_row" CHECK ("instance_revision"."id")
);
--> statement-breakpoint
CREATE TABLE "instance_setting" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text,
	"changed_at_revision" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" bigint,
	CONSTRAINT "instance_setting_key_shape" CHECK ("instance_setting"."key" ~ '^[a-z][a-z0-9-]{0,63}$'),
	CONSTRAINT "instance_setting_value_check" CHECK ("instance_setting"."value" is json)
);
--> statement-breakpoint
CREATE TABLE "instance_setting_entry" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "instance_setting_entry_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"list_key" text NOT NULL,
	"entry_key" text NOT NULL,
	"value" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	CONSTRAINT "instance_setting_entry_natural_key" UNIQUE("list_key","entry_key"),
	CONSTRAINT "instance_setting_entry_key_shape" CHECK (char_length("instance_setting_entry"."entry_key") between 1 and 255),
	CONSTRAINT "instance_setting_entry_value_check" CHECK ("instance_setting_entry"."value" is json)
);
--> statement-breakpoint
ALTER TABLE "instance_setting_entry" ADD CONSTRAINT "instance_setting_entry_list_key_instance_setting_key_fk" FOREIGN KEY ("list_key") REFERENCES "public"."instance_setting"("key") ON DELETE no action ON UPDATE no action;