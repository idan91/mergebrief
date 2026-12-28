-- widens generation_phase_check
ALTER TABLE "generation" DROP CONSTRAINT "generation_phase_check";--> statement-breakpoint
ALTER TABLE "brief" ADD COLUMN "opens_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "generation" ADD CONSTRAINT "generation_phase_check" CHECK ("generation"."phase" is null or "generation"."phase" in ('fetching', 'redacting', 'generating', 'writing', 'explaining'));