import { z } from "zod/v4";
import {
  effortSchema,
  modelIdSchema,
  explanationProviderRoutingSchema,
} from "../config/generator-config";
import { ProviderConnectionTypes } from "types/connections";
import { GeneratorKnobLimits, Providers } from "types/generator-config";
import type { ExplanationUsage } from "./types";

const TextSchema = z
  .string()
  .regex(/\S/)
  .refine((text) => text.isWellFormed());
const MessageSchema = z
  .object({
    type: z.literal("message"),
    phase: z.literal("final_answer").nullish(),
    role: z.literal("assistant"),
    status: z.literal("completed"),
    content: z.array(
      z.object({ type: z.literal("output_text"), text: z.string() }),
    ),
  })
  .transform(({ content }) => content.map(({ text }) => text).join(""));
const ReasoningSchema = z
  .object({
    type: z.literal("reasoning"),
    status: z.literal("completed").optional(),
  })
  .transform(() => undefined);
/** What a model says before its final answer. */
const CommentarySchema = z
  .object({ type: z.literal("message"), phase: z.literal("commentary") })
  .transform(() => undefined);

const ResponseSchema = z.object({
  status: z.literal("completed"),
  error: z.null().optional(),
  incomplete_details: z.null().optional(),
  model: modelIdSchema,
  reasoning: z.object({ effort: effortSchema.nullish() }).nullish(),
  output: z
    .array(z.union([MessageSchema, ReasoningSchema, CommentarySchema]))
    .transform((items) => items.filter((text) => text !== undefined))
    .refine((answers) => answers.length === 1)
    .transform((answers) => answers.join(""))
    .pipe(TextSchema),
});

const UsageSchema = z
  .object({
    input_tokens: z.int().nonnegative(),
    output_tokens: z.int().nonnegative(),
    total_tokens: z.int().nonnegative().optional(),
    output_tokens_details: z
      .object({ reasoning_tokens: z.int().nonnegative().optional() })
      .nullish(),
  })
  .refine((counts) => {
    const total = counts.input_tokens + counts.output_tokens;
    const consistent =
      counts.total_tokens === undefined || counts.total_tokens === total;
    const reasoning = counts.output_tokens_details?.reasoning_tokens;
    const inclusive =
      reasoning === undefined || reasoning <= counts.output_tokens;
    const valid = consistent && inclusive;
    return valid;
  })
  .transform((counts) => {
    const reasoningTokens = counts.output_tokens_details?.reasoning_tokens;
    const usage: ExplanationUsage = {
      inputTokens: counts.input_tokens,
      outputTokens: counts.output_tokens,
    };
    if (reasoningTokens !== undefined) {
      usage.reasoningTokens = reasoningTokens;
    }
    return usage;
  });

const TerminalSchema = z.object({
  status: z.literal(["completed", "failed", "incomplete", "cancelled"]),
});

const EnvelopeSchema = z.object({
  usage: UsageSchema.nullish(),
});

export const OpenAiSchemas = {
  terminal: TerminalSchema,
  envelope: EnvelopeSchema,
  answer: ResponseSchema.transform(({ model, reasoning, output }) => ({
    model,
    effort: reasoning?.effort,
    text: output,
  })),
};

const AnthropicBlockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal(["thinking", "redacted_thinking"]) }),
]);
const AnthropicUsageSchema = z
  .object({
    input_tokens: z.int().nonnegative(),
    cache_read_input_tokens: z.int().nonnegative().nullish(),
    cache_creation_input_tokens: z.int().nonnegative().nullish(),
    output_tokens: z.int().nonnegative(),
    output_tokens_details: z
      .object({ thinking_tokens: z.int().nonnegative() })
      .nullish(),
  })
  .transform(
    (counts): z.input<typeof UsageSchema> => ({
      input_tokens:
        counts.input_tokens +
        (counts.cache_read_input_tokens ?? 0) +
        (counts.cache_creation_input_tokens ?? 0),
      output_tokens: counts.output_tokens,
      output_tokens_details: {
        reasoning_tokens: counts.output_tokens_details?.thinking_tokens,
      },
    }),
  )
  .pipe(UsageSchema);

export const AnthropicSchemas = {
  terminal: z.object({
    stop_reason: z.literal([
      "end_turn",
      "max_tokens",
      "stop_sequence",
      "tool_use",
      "pause_turn",
      "refusal",
      "model_context_window_exceeded",
    ]),
  }),
  envelope: z.object({ usage: AnthropicUsageSchema.nullish() }),
  answer: z
    .object({
      model: modelIdSchema,
      error: z.null().optional(),
      type: z.literal("message"),
      role: z.literal("assistant"),
      stop_reason: z.literal("end_turn"),
      content: z
        .array(AnthropicBlockSchema)
        .transform((blocks) => {
          const texts = blocks.map((block) =>
            block.type === "text" ? block.text : "",
          );
          return texts.join("");
        })
        .pipe(TextSchema),
    })
    .transform(({ model, content }) => ({ model, text: content })),
};

const OpenRouterUsageSchema = z
  .object({
    prompt_tokens: z.int().nonnegative(),
    completion_tokens: z.int().nonnegative(),
    total_tokens: z.int().nonnegative().optional(),
    completion_tokens_details: z
      .object({ reasoning_tokens: z.int().nonnegative().optional() })
      .nullish(),
  })
  .transform(
    (counts): z.input<typeof UsageSchema> => ({
      input_tokens: counts.prompt_tokens,
      output_tokens: counts.completion_tokens,
      total_tokens: counts.total_tokens,
      output_tokens_details: counts.completion_tokens_details,
    }),
  )
  .pipe(UsageSchema);

export const OpenRouterSchemas = {
  terminal: z.object({
    choices: z.tuple([
      z.object({
        finish_reason: z.literal([
          "stop",
          "length",
          "tool_calls",
          "content_filter",
          "error",
        ]),
      }),
    ]),
  }),
  envelope: z.object({ usage: OpenRouterUsageSchema.nullish() }),
  answer: z
    .object({
      model: modelIdSchema,
      error: z.null().optional(),
      choices: z.tuple([
        z.object({
          finish_reason: z.literal("stop"),
          error: z.null().optional(),
          message: z.object({
            role: z.literal("assistant"),
            content: TextSchema,
            refusal: z.null().optional(),
            tool_calls: z.tuple([]).nullish(),
            function_call: z.null().optional(),
          }),
        }),
      ]),
    })
    .transform(({ model, choices }) => ({
      model,
      text: choices[0].message.content,
    })),
};

const OPENROUTER_ROUTING_MODEL =
  /^(?:openrouter\/(?:auto|free|fusion)(?::|$)|@)|:online(?::|$)/i;

export const AttemptSchema = z.object({
  route: z
    .object({
      provider: z.enum(ProviderConnectionTypes),
      providerRouting: explanationProviderRoutingSchema.optional(),
      model: modelIdSchema.regex(/^[!-~]+$/),
      effort: effortSchema,
    })
    .refine(({ provider, model }) => {
      const implicitRouting =
        provider === Providers.OPENROUTER &&
        OPENROUTER_ROUTING_MODEL.test(model);
      return !implicitRouting;
    })
    .optional(),
  packet: TextSchema,
  maxInputTokens: z.int().positive(),
  maxOutputTokens: z.int().positive(),
  timeoutMs: z.int().positive().max(GeneratorKnobLimits.MAX_TIMEOUT_MS),
});

export const ConnectionSchema = z.object({
  verified: z.literal(true),
  host: z.string(),
  apiKey: z.string().regex(/^[!-~]+$/),
});

export const AnthropicCountSchema = z.object({
  error: z.null().optional(),
  input_tokens: z.int().positive(),
});
export const InputCountSchema = AnthropicCountSchema.extend({
  object: z.literal("response.input_tokens"),
});
