CREATE TABLE "review_attempt" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "review_attempt_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"installation_id" bigint,
	"brief_id" bigint NOT NULL,
	"reviewer_id" bigint NOT NULL,
	"account" text NOT NULL,
	"preview_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"version" integer NOT NULL,
	"fingerprint" text NOT NULL,
	"outcome" text NOT NULL,
	"body" text NOT NULL,
	"draft_ids" bigint[] NOT NULL,
	"status" text NOT NULL,
	"publish_claim" uuid,
	"review_id" bigint,
	"review_node_id" text,
	"comments" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_attempt_preview_id_unique" UNIQUE("preview_id"),
	CONSTRAINT "review_attempt_status_check" CHECK ("review_attempt"."status" in ('preview', 'claimed', 'dispatched', 'confirmed', 'rejected')),
	CONSTRAINT "review_attempt_outcome_check" CHECK ("review_attempt"."outcome" in ('comment', 'approve', 'request-changes')),
	CONSTRAINT "review_attempt_comments_check" CHECK ("review_attempt"."comments" is json array),
	CONSTRAINT "review_attempt_dispatch_check" CHECK ("review_attempt"."status" not in ('dispatched','confirmed') or ("review_attempt"."review_id" is not null and "review_attempt"."comments" is not null and "review_attempt"."publish_claim" is not null))
);
--> statement-breakpoint
ALTER TABLE "review_attempt" ADD CONSTRAINT "review_attempt_brief_id_brief_id_fk" FOREIGN KEY ("brief_id") REFERENCES "public"."brief"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "review_attempt_brief_reviewer_idx" ON "review_attempt" USING btree ("brief_id","reviewer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "review_attempt_claim_idx" ON "review_attempt" USING btree ("publish_claim");--> statement-breakpoint
CREATE UNIQUE INDEX "review_attempt_review_idx" ON "review_attempt" USING btree ("brief_id","review_id");