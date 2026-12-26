import { z } from "zod/v4";
import { Providers } from "types/generator-config";
import { effortSchema, modelIdSchema } from "../../config/generator-config";
import { AnthropicSchemas, AttemptSchema } from "../schemas";

const subscriptions = [
  Providers.CLAUDE_CODE,
  Providers.CODEX,
  Providers.CURSOR,
] as const;

export const SubscriptionAttemptSchema = AttemptSchema.extend({
  route: z.object({
    provider: z.literal(subscriptions),
    model: modelIdSchema.regex(/^[a-zA-Z0-9][!-~]*$/),
    effort: effortSchema,
  }),
});

const TokenCount = z.int().nonnegative();
export const ClaudeResultSchema = AnthropicSchemas.envelope.extend({
  type: z.literal("result"),
  subtype: z.literal("success"),
  is_error: z.literal(false),
  result: AttemptSchema.shape.packet,
  stop_reason: z.string().nullish(),
});

export const CodexTurnSchema = z.object({
  type: z.literal("turn.completed"),
  usage: z
    .object({
      input_tokens: TokenCount,
      output_tokens: TokenCount,
      reasoning_output_tokens: TokenCount.optional(),
    })
    .nullish(),
});

export const CodexEventSchema = z.object({
  type: z.string(),
  item: z.object({ type: z.string(), text: z.unknown().optional() }).optional(),
});

export const CursorResultSchema = ClaudeResultSchema.extend({
  usage: z
    .object({ inputTokens: TokenCount, outputTokens: TokenCount })
    .optional(),
});

export const CursorInitSchema = z.object({
  type: z.literal("system"),
  subtype: z.literal("init"),
  permissionMode: z.literal("plan"),
});
