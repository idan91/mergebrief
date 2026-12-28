-- contracts 0.6.3
ALTER TABLE "combined_attempt" DROP COLUMN "reserved_micros";--> statement-breakpoint
ALTER TABLE "combined_attempt" DROP COLUMN "billed_micros";--> statement-breakpoint
ALTER TABLE "generation_attempt" DROP COLUMN "combined_repo_id";--> statement-breakpoint
ALTER TABLE "generation_attempt" DROP COLUMN "combined_pr_number";--> statement-breakpoint
ALTER TABLE "generation_attempt" DROP COLUMN "combined_reviewer_id";--> statement-breakpoint
ALTER TABLE "generation_attempt" DROP COLUMN "combined_tokens";--> statement-breakpoint
ALTER TABLE "generation_attempt" DROP COLUMN "combined_micros";