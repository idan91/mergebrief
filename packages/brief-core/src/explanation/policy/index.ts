import { EXPLANATION_SETTING_KEY } from "./consts";
import { readGeneratorRoute } from "./generator";
import { explanationPolicySchema } from "./schemas";
import {
  ExplanationModes,
  type ExplanationPolicy,
  type EffectiveExplanationPolicy,
  type PolicyRepository,
} from "./types";
export { generatorRoute } from "./generator";
export {
  EXPLANATION_INPUT_TOKENS,
  EXPLANATION_OUTPUT_TOKENS,
  EXPLANATION_TIMEOUT_MS,
  SPLIT_EXPLANATION_TIMEOUT_MS,
  EXPLANATION_SETTING_KEYS,
  EXPLANATION_SETTING_KEY,
  MAX_REPOSITORIES,
} from "./consts";
export { explanationPolicySchema, explanationRouteSchema } from "./schemas";
export {
  ExplanationModes,
  type ExplanationMode,
  type ExplanationPolicy,
  type ExplanationPolicyRoute,
  type EffectiveExplanationPolicy,
} from "./types";
export { decideExplanationEffect } from "./effect";
export { isSubscriptionProvider } from "./subscription";
export { countExplanationRuns, quoteExplanation } from "./quote";

function coversRepository(
  policy: ExplanationPolicy,
  { repoId, installed }: PolicyRepository,
) {
  return policy.allRepositories
    ? installed
    : policy.repositories.includes(repoId);
}

/** Whether explanations are off for the whole Instance. An unreadable value is not: nobody chose it. */
export function isExplanationTurnedOff(
  settings: ReadonlyMap<string, unknown>,
): boolean {
  const stored = settings.get(EXPLANATION_SETTING_KEY);
  if (stored === undefined) {
    return true;
  }
  const parsed = explanationPolicySchema.safeParse(stored);
  return parsed.success && parsed.data.mode === ExplanationModes.OFF;
}

/** The Operator's policy for one repository. Undefined shows and generates nothing. */
export function readExplanationPolicy(
  settings: ReadonlyMap<string, unknown>,
  repository: PolicyRepository,
): EffectiveExplanationPolicy | undefined {
  const parsed = explanationPolicySchema.safeParse(
    settings.get(EXPLANATION_SETTING_KEY),
  );
  if (!parsed.success) {
    return undefined;
  }
  const { mode, allRepositories, route } = parsed.data;
  if (
    mode === ExplanationModes.OFF ||
    !coversRepository(parsed.data, repository)
  ) {
    return undefined;
  }
  const recipient = route ?? readGeneratorRoute(settings);
  return recipient
    ? { mode, allRepositories, route: recipient }
    : { mode, allRepositories };
}
