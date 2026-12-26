import {
  Efforts,
  GeneratorKnobLimits,
  Providers,
} from "types/generator-config";
import { z } from "zod/v4";
import { MAX_REPOSITORIES } from "./consts";

const count = z.int().nonnegative();
const positive = z.int().positive();
const limits = z.strictObject({
  inputTokens: positive,
  outputTokens: positive,
  totalTokens: positive,
  timeoutMs: positive.max(GeneratorKnobLimits.MAX_TIMEOUT_MS),
});
const route = z.strictObject({
  provider: z.enum(Providers),
  model: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/@+[\]-]{0,255}$/),
  effort: z.enum(Efforts),
});
const tariff = z.strictObject({
  inputMicrosPerMillion: positive,
  outputMicrosPerMillion: positive,
});
const usage = z.strictObject({ runs: count, tokens: count, micros: count });
const scopes = z.strictObject({
  instance: usage,
  repository: usage,
  caller: usage,
  pullRequest: usage,
  provider: usage,
});
const repository = z.strictObject({
  repoId: z.string().regex(/^[1-9][0-9]{0,18}$/),
  initial: z.boolean().optional(),
  updates: z.boolean().optional(),
  display: z.boolean().optional(),
  limits: limits.partial().optional(),
  daily: usage.partial().optional(),
});
export const combinedPolicySchema = z.strictObject({
  display: z.boolean(),
  initial: z.boolean(),
  updates: z.boolean(),
  limits,
  route,
  useSharedBudget: z.boolean().exactOptional(),
  useGenerator: z.boolean().exactOptional(),
  answerTokens: positive,
  reasoningTokens: positive,
  tariff: tariff.optional(),
  allowUnpricedSubscription: z.boolean(),
  daily: scopes,
  allRepositories: z.boolean().exactOptional(),
  repositories: z
    .array(repository)
    .max(MAX_REPOSITORIES)
    .refine((entries) => {
      const ids = entries.map((entry) => entry.repoId);
      return new Set(ids).size === ids.length;
    }),
});
export const combinedRequestSchema = z.strictObject({
  inputTokens: positive,
  update: z.boolean(),
  meter: scopes,
  transport: route.extend({
    limits,
    singleAttempt: z.boolean(),
    inclusiveOutput: z.boolean(),
    hardDeadline: z.boolean(),
    subscription: z.boolean(),
  }),
});
