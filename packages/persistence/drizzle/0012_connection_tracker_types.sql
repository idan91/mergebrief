-- widens connection_type_check
ALTER TABLE "connection" DROP CONSTRAINT "connection_type_check";--> statement-breakpoint
ALTER TABLE "connection" ADD CONSTRAINT "connection_type_check" CHECK ("connection"."type" in ('anthropic', 'openai', 'openrouter', 'notion', 'jira'));
