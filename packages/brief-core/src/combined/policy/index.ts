import { COMBINED_SETTING_KEY } from "./consts";
import { readGeneratorRoute } from "./generator";
import { combinedPolicySchema } from "./schemas";
import {
  CombinedModes,
  type CombinedPolicy,
  type EffectiveCombinedPolicy,
  type PolicyRepository,
} from "./types";
export { generatorRoute } from "./generator";
export {
  COMBINED_INPUT_TOKENS,
  COMBINED_OUTPUT_TOKENS,
  COMBINED_TIMEOUT_MS,
  COMBINED_SETTING_KEYS,
  COMBINED_SETTING_KEY,
  MAX_REPOSITORIES,
} from "./consts";
export { combinedPolicySchema, combinedRouteSchema } from "./schemas";
export {
  CombinedModes,
  type CombinedMode,
  type CombinedPolicy,
  type CombinedPolicyRoute,
  type EffectiveCombinedPolicy,
} from "./types";
export { decideCombinedEffect } from "./effect";
export { isSubscriptionProvider } from "./subscription";
export { quoteCombined } from "./quote";

function coversRepository(
  policy: CombinedPolicy,
  { repoId, installed }: PolicyRepository,
) {
  return policy.allRepositories
    ? installed
    : policy.repositories.includes(repoId);
}

/** Whether explanations are off for the whole Instance. An unreadable value is not: nobody chose it. */
export function isCombinedTurnedOff(
  settings: ReadonlyMap<string, unknown>,
): boolean {
  const stored = settings.get(COMBINED_SETTING_KEY);
  if (stored === undefined) {
    return true;
  }
  const parsed = combinedPolicySchema.safeParse(stored);
  return parsed.success && parsed.data.mode === CombinedModes.OFF;
}

/** The Operator's policy for one repository. Undefined shows and generates nothing. */
export function readCombinedPolicy(
  settings: ReadonlyMap<string, unknown>,
  repository: PolicyRepository,
): EffectiveCombinedPolicy | undefined {
  const parsed = combinedPolicySchema.safeParse(
    settings.get(COMBINED_SETTING_KEY),
  );
  if (!parsed.success) {
    return undefined;
  }
  const { mode, allRepositories, route } = parsed.data;
  if (
    mode === CombinedModes.OFF ||
    !coversRepository(parsed.data, repository)
  ) {
    return undefined;
  }
  const recipient = route ?? readGeneratorRoute(settings);
  return recipient
    ? { mode, allRepositories, route: recipient }
    : { mode, allRepositories };
}
