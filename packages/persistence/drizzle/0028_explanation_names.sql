-- contracts 0.6.3
ALTER TABLE "combined_attempt" RENAME TO "explanation_attempt";
--> statement-breakpoint
ALTER TABLE "combined_observation" RENAME TO "explanation_observation";
--> statement-breakpoint
ALTER TABLE "combined_result" RENAME TO "explanation_result";
--> statement-breakpoint
ALTER SEQUENCE "combined_attempt_id_seq" RENAME TO "explanation_attempt_id_seq";
--> statement-breakpoint
ALTER TABLE "explanation_attempt" RENAME CONSTRAINT "combined_attempt_pkey" TO "explanation_attempt_pkey";
--> statement-breakpoint
ALTER TABLE "explanation_attempt" RENAME CONSTRAINT "combined_attempt_pull_request_id_pull_request_id_fk" TO "explanation_attempt_pull_request_id_pull_request_id_fk";
--> statement-breakpoint
ALTER TABLE "explanation_attempt" RENAME CONSTRAINT "combined_attempt_brief_id_brief_id_fk" TO "explanation_attempt_brief_id_brief_id_fk";
--> statement-breakpoint
ALTER TABLE "explanation_attempt" RENAME CONSTRAINT "combined_attempt_run_id_unique" TO "explanation_attempt_run_id_unique";
--> statement-breakpoint
ALTER TABLE "explanation_attempt" RENAME CONSTRAINT "combined_attempt_state_check" TO "explanation_attempt_state_check";
--> statement-breakpoint
ALTER TABLE "explanation_attempt" RENAME CONSTRAINT "combined_attempt_origin_check" TO "explanation_attempt_origin_check";
--> statement-breakpoint
ALTER TABLE "explanation_attempt" RENAME CONSTRAINT "combined_attempt_reviewer_check" TO "explanation_attempt_reviewer_check";
--> statement-breakpoint
ALTER TABLE "explanation_attempt" RENAME CONSTRAINT "combined_attempt_inputs_check" TO "explanation_attempt_inputs_check";
--> statement-breakpoint
ALTER INDEX "combined_attempt_pr_idx" RENAME TO "explanation_attempt_pr_idx";
--> statement-breakpoint
ALTER INDEX "combined_attempt_revision_idx" RENAME TO "explanation_attempt_revision_idx";
--> statement-breakpoint
ALTER INDEX "combined_attempt_active_idx" RENAME TO "explanation_attempt_active_idx";
--> statement-breakpoint
ALTER SEQUENCE "combined_observation_id_seq" RENAME TO "explanation_observation_id_seq";
--> statement-breakpoint
ALTER TABLE "explanation_observation" RENAME CONSTRAINT "combined_observation_pkey" TO "explanation_observation_pkey";
--> statement-breakpoint
ALTER TABLE "explanation_observation" RENAME CONSTRAINT "combined_observation_pull_request_id_pull_request_id_fk" TO "explanation_observation_pull_request_id_pull_request_id_fk";
--> statement-breakpoint
ALTER TABLE "explanation_observation" RENAME CONSTRAINT "combined_observation_brief_id_brief_id_fk" TO "explanation_observation_brief_id_brief_id_fk";
--> statement-breakpoint
ALTER TABLE "explanation_observation" RENAME CONSTRAINT "combined_observation_body_check" TO "explanation_observation_body_check";
--> statement-breakpoint
ALTER INDEX "combined_observation_pr_idx" RENAME TO "explanation_observation_pr_idx";
--> statement-breakpoint
ALTER INDEX "combined_observation_version_idx" RENAME TO "explanation_observation_version_idx";
--> statement-breakpoint
ALTER SEQUENCE "combined_result_id_seq" RENAME TO "explanation_result_id_seq";
--> statement-breakpoint
ALTER TABLE "explanation_result" RENAME CONSTRAINT "combined_result_pkey" TO "explanation_result_pkey";
--> statement-breakpoint
ALTER TABLE "explanation_result" RENAME CONSTRAINT "combined_result_pull_request_id_pull_request_id_fk" TO "explanation_result_pull_request_id_pull_request_id_fk";
--> statement-breakpoint
ALTER TABLE "explanation_result" RENAME CONSTRAINT "combined_result_brief_id_brief_id_fk" TO "explanation_result_brief_id_brief_id_fk";
--> statement-breakpoint
ALTER TABLE "explanation_result" RENAME CONSTRAINT "combined_result_attempt_id_combined_attempt_id_fk" TO "explanation_result_attempt_id_explanation_attempt_id_fk";
--> statement-breakpoint
ALTER TABLE "explanation_result" RENAME CONSTRAINT "combined_result_body_check" TO "explanation_result_body_check";
--> statement-breakpoint
ALTER INDEX "combined_result_attempt_idx" RENAME TO "explanation_result_attempt_idx";
--> statement-breakpoint
ALTER INDEX "combined_result_pr_idx" RENAME TO "explanation_result_pr_idx";
--> statement-breakpoint
ALTER INDEX "combined_result_revision_idx" RENAME TO "explanation_result_revision_idx";
--> statement-breakpoint
UPDATE "instance_setting" SET "key" = 'explanation-policy' WHERE "key" = 'combined-policy';
