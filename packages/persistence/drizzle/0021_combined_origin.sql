ALTER TABLE "combined_attempt" ALTER COLUMN "reviewer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "combined_attempt" ADD COLUMN "origin" text DEFAULT 'reviewer' NOT NULL;--> statement-breakpoint
ALTER TABLE "combined_attempt" ADD CONSTRAINT "combined_attempt_origin_check" CHECK ("combined_attempt"."origin" in ('reviewer', 'automatic'));--> statement-breakpoint
ALTER TABLE "combined_attempt" ADD CONSTRAINT "combined_attempt_reviewer_check" CHECK (("combined_attempt"."origin" = 'automatic') = ("combined_attempt"."reviewer_id" is null));