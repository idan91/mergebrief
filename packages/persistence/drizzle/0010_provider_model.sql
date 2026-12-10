CREATE TABLE "provider_model" (
	"provider" text NOT NULL,
	"model_id" text NOT NULL,
	"display_name" text,
	"released_at" timestamp with time zone,
	"line" text,
	"lifecycle" text,
	"retires_at" timestamp with time zone,
	"provider_rank" integer NOT NULL,
	"is_lead" boolean NOT NULL,
	"refreshed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "provider_model_pkey" PRIMARY KEY("provider","model_id"),
	CONSTRAINT "provider_model_provider_check" CHECK ("provider_model"."provider" in ('anthropic', 'openai', 'openrouter')),
	CONSTRAINT "provider_model_model_id_check" CHECK ("provider_model"."model_id" <> ''),
	CONSTRAINT "provider_model_lifecycle_check" CHECK ("provider_model"."lifecycle" is null or "provider_model"."lifecycle" in ('active', 'deprecated', 'retired'))
);
