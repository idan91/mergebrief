import { z } from "zod/v4";
import { Efforts, GeneratorKnobLimits } from "types/generator-config";
import { COMBINED_ORIGIN } from "./body";
import type { CombinedUsage } from "./types";
import { CombinedModels } from "types/combined";

const TextSchema = z
  .string()
  .regex(/\S/)
  .refine((text) => text.isWellFormed());
const MessageSchema = z.object({
  type: z.literal("message"),
  phase: z.literal("final_answer").nullish(),
  role: z.literal("assistant"),
  status: z.literal("completed"),
  content: z.tuple([
    z.object({ type: z.literal("output_text"), text: TextSchema }),
  ]),
});

export const ResponseSchema = z.object({
  status: z.literal("completed"),
  error: z.null().optional(),
  incomplete_details: z.null().optional(),
  model: z.literal(CombinedModels.ASTRA),
  reasoning: z.object({ effort: z.literal(Efforts.MEDIUM) }),
  output: z
    .union([
      z.tuple([MessageSchema]),
      z.tuple([
        z.object({
          type: z.literal("reasoning"),
          status: z.literal("completed").optional(),
        }),
        MessageSchema,
      ]),
    ])
    .transform((items) => (items.length === 1 ? items[0] : items[1])),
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
    const usage: CombinedUsage = {
      inputTokens: counts.input_tokens,
      outputTokens: counts.output_tokens,
    };
    if (reasoningTokens !== undefined) {
      usage.reasoningTokens = reasoningTokens;
    }
    return usage;
  });

export const TerminalSchema = z.object({
  status: z.literal(["completed", "failed", "incomplete", "cancelled"]),
});

export const EnvelopeSchema = z.object({
  usage: UsageSchema.nullish(),
});

export const AttemptSchema = z.object({
  packet: TextSchema,
  inputTokens: z.int().positive(),
  maxOutputTokens: z.int().positive(),
  timeoutMs: z.int().positive().max(GeneratorKnobLimits.MAX_TIMEOUT_MS),
});

export const ConnectionSchema = z.object({
  verified: z.literal(true),
  host: z.literal(COMBINED_ORIGIN),
  apiKey: z.string().regex(/^[!-~]+$/),
});

export const InputCountSchema = z.object({
  object: z.literal("response.input_tokens"),
  input_tokens: z.int().positive(),
});
