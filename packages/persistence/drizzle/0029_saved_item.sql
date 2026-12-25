-- contracts 0.6.3
ALTER TABLE "review_plan" RENAME TO "saved_item";
--> statement-breakpoint
ALTER SEQUENCE "review_plan_id_seq" RENAME TO "saved_item_id_seq";
--> statement-breakpoint
ALTER TABLE "saved_item" RENAME COLUMN "plan_id" TO "item_id";
--> statement-breakpoint
ALTER TABLE "saved_item" RENAME CONSTRAINT "review_plan_pkey" TO "saved_item_pkey";
--> statement-breakpoint
ALTER TABLE "saved_item" RENAME CONSTRAINT "review_plan_review_session_id_review_session_id_fk" TO "saved_item_review_session_id_review_session_id_fk";
--> statement-breakpoint
ALTER TABLE "saved_item" RENAME CONSTRAINT "review_plan_natural_key" TO "saved_item_natural_key";
--> statement-breakpoint
ALTER TABLE "saved_item" RENAME CONSTRAINT "review_plan_version_check" TO "saved_item_version_check";
--> statement-breakpoint
ALTER TABLE "saved_item" RENAME CONSTRAINT "review_plan_body_check" TO "saved_item_body_check";
