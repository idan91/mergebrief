CREATE TABLE "review_plan" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "review_plan_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"installation_id" bigint,
	"review_session_id" bigint NOT NULL,
	"plan_id" text NOT NULL,
	"version" integer NOT NULL,
	"body_version" integer NOT NULL,
	"body" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_plan_natural_key" UNIQUE("review_session_id","plan_id"),
	CONSTRAINT "review_plan_version_check" CHECK ("review_plan"."version" > 0),
	CONSTRAINT "review_plan_body_check" CHECK ("review_plan"."body" is json object)
);
--> statement-breakpoint
ALTER TABLE "review_plan" ADD CONSTRAINT "review_plan_review_session_id_review_session_id_fk" FOREIGN KEY ("review_session_id") REFERENCES "public"."review_session"("id") ON DELETE cascade ON UPDATE no action;