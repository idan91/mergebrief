-- widens connection_type_check
ALTER TABLE "connection" DROP CONSTRAINT "connection_type_check";--> statement-breakpoint
ALTER TABLE "connection" ADD COLUMN "owner_id" bigint;--> statement-breakpoint
ALTER TABLE "connection" ADD CONSTRAINT "connection_owner_id_check" CHECK ("connection"."owner_id" is null or "connection"."type" = 'github');--> statement-breakpoint
ALTER TABLE "connection" ADD CONSTRAINT "connection_type_check" CHECK ("connection"."type" in ('anthropic', 'openai', 'openrouter', 'notion', 'jira', 'github'));