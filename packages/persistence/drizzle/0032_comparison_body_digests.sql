ALTER TABLE "comparison_marks" ADD COLUMN "body_digest" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "delta" ADD COLUMN "body_digest" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "revision_narrative" ADD COLUMN "body_digest" text DEFAULT '' NOT NULL;