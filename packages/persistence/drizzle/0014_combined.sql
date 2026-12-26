CREATE TABLE "combined_attempt" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "combined_attempt_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"installation_id" bigint,
	"pull_request_id" bigint NOT NULL,
	"brief_id" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"request_key" text NOT NULL,
	"reviewer_id" bigint NOT NULL,
	"state" text NOT NULL,
	"inputs" text NOT NULL,
	"run_id" uuid,
	"dispatched_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"failure" text,
	"input_tokens" integer,
	"output_tokens" integer,
	"reserved_micros" bigint,
	"billed_micros" bigint,
	CONSTRAINT "combined_attempt_run_id_unique" UNIQUE("run_id"),
	CONSTRAINT "combined_attempt_state_check" CHECK ("combined_attempt"."state" in ('waiting', 'dispatching', 'validating', 'completed', 'failed', 'uncertain', 'limited', 'superseded')),
	CONSTRAINT "combined_attempt_inputs_check" CHECK ("combined_attempt"."inputs" is json object)
);
--> statement-breakpoint
CREATE TABLE "combined_observation" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "combined_observation_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"installation_id" bigint,
	"pull_request_id" bigint NOT NULL,
	"brief_id" bigint NOT NULL,
	"source_key" text NOT NULL,
	"source_version" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "combined_observation_body_check" CHECK ("combined_observation"."body" is json object)
);
--> statement-breakpoint
CREATE TABLE "combined_result" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "combined_result_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"installation_id" bigint,
	"pull_request_id" bigint NOT NULL,
	"brief_id" bigint NOT NULL,
	"attempt_id" bigint NOT NULL,
	"body_version" integer NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "combined_result_body_check" CHECK ("combined_result"."body" is json object)
);
--> statement-breakpoint
ALTER TABLE "combined_attempt" ADD CONSTRAINT "combined_attempt_pull_request_id_pull_request_id_fk" FOREIGN KEY ("pull_request_id") REFERENCES "public"."pull_request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "combined_attempt" ADD CONSTRAINT "combined_attempt_brief_id_brief_id_fk" FOREIGN KEY ("brief_id") REFERENCES "public"."brief"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "combined_observation" ADD CONSTRAINT "combined_observation_pull_request_id_pull_request_id_fk" FOREIGN KEY ("pull_request_id") REFERENCES "public"."pull_request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "combined_observation" ADD CONSTRAINT "combined_observation_brief_id_brief_id_fk" FOREIGN KEY ("brief_id") REFERENCES "public"."brief"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "combined_result" ADD CONSTRAINT "combined_result_pull_request_id_pull_request_id_fk" FOREIGN KEY ("pull_request_id") REFERENCES "public"."pull_request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "combined_result" ADD CONSTRAINT "combined_result_brief_id_brief_id_fk" FOREIGN KEY ("brief_id") REFERENCES "public"."brief"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "combined_result" ADD CONSTRAINT "combined_result_attempt_id_combined_attempt_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."combined_attempt"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "combined_attempt_pr_idx" ON "combined_attempt" USING btree ("pull_request_id");--> statement-breakpoint
CREATE INDEX "combined_attempt_revision_idx" ON "combined_attempt" USING btree ("brief_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "combined_attempt_active_idx" ON "combined_attempt" USING btree ("brief_id","request_key") WHERE "combined_attempt"."state" in ('waiting', 'dispatching', 'validating', 'uncertain');--> statement-breakpoint
CREATE INDEX "combined_observation_pr_idx" ON "combined_observation" USING btree ("pull_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "combined_observation_version_idx" ON "combined_observation" USING btree ("brief_id","source_key","source_version");--> statement-breakpoint
CREATE UNIQUE INDEX "combined_result_attempt_idx" ON "combined_result" USING btree ("attempt_id");--> statement-breakpoint
CREATE INDEX "combined_result_pr_idx" ON "combined_result" USING btree ("pull_request_id","id");--> statement-breakpoint
CREATE INDEX "combined_result_revision_idx" ON "combined_result" USING btree ("brief_id","id");