ALTER TABLE "generation_attempt" ADD COLUMN "combined_repo_id" bigint;--> statement-breakpoint
ALTER TABLE "generation_attempt" ADD COLUMN "combined_pr_number" integer;--> statement-breakpoint
ALTER TABLE "generation_attempt" ADD COLUMN "combined_reviewer_id" bigint;--> statement-breakpoint
ALTER TABLE "generation_attempt" ADD COLUMN "combined_tokens" bigint;--> statement-breakpoint
ALTER TABLE "generation_attempt" ADD COLUMN "combined_micros" bigint;