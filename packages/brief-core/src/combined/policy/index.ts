import { SaveEffects, type SaveEffect } from "types/instance-settings";
import { resolveCombinedPolicy } from "./generator";
import { SCOPES } from "./consts";
import { combinedPolicySchema } from "./schemas";
import type {
  CombinedPolicy,
  CombinedLimits,
  EffectiveCombinedPolicy,
} from "./types";
export {
  generatorRoute,
  readGeneratorRoute,
  resolveCombinedPolicy,
} from "./generator";
export {
  COMBINED_SETTING_KEYS,
  COMBINED_SETTING_KEY,
  MAX_REPOSITORIES,
} from "./consts";
export { combinedPolicySchema } from "./schemas";
export {
  type CombinedPolicy,
  type CombinedMeter,
  type CombinedRequest,
  type EffectiveCombinedPolicy,
} from "./types";
export { isSubscriptionProvider } from "./subscription";
export { resolveCombinedTransport, isLegacyCombinedRoute } from "./transport";
export { quoteCombined } from "./quote";

function lower(value: number, override: number | undefined) {
  return Math.min(value, override ?? value);
}

function restrictLimits(
  upper: CombinedLimits,
  local: CombinedPolicy["repositories"][number]["limits"],
) {
  return {
    inputTokens: lower(upper.inputTokens, local?.inputTokens),
    outputTokens: lower(upper.outputTokens, local?.outputTokens),
    totalTokens: lower(upper.totalTokens, local?.totalTokens),
    timeoutMs: lower(upper.timeoutMs, local?.timeoutMs),
  };
}

/** Read one versioned Operator setting. Listed restrictions apply in either scope. */
export function readCombinedPolicy(
  raw: unknown,
  repoId: string,
  settings?: ReadonlyMap<string, unknown>,
  installed = false,
): EffectiveCombinedPolicy | undefined {
  const parsed = combinedPolicySchema.safeParse(raw);
  if (!parsed.success || (parsed.data.allRepositories && !installed)) {
    return undefined;
  }
  const repo = parsed.data.repositories.find((item) => item.repoId === repoId);
  if (
    repo === undefined &&
    (!parsed.data.allRepositories ||
      !combinedPolicySchema.shape.repositories.element.shape.repoId.safeParse(
        repoId,
      ).success)
  ) {
    return undefined;
  }
  if (parsed.data.useGenerator && !settings) {
    return undefined;
  }
  const policy = settings
    ? resolveCombinedPolicy(parsed.data, settings)
    : parsed.data;
  return restrictPolicy(policy, repo);
}

// Only extra explanation limits are optional. Dispatch still charges the instance run cap.
const NO_EXTRA_LIMIT = {
  runs: Number.MAX_SAFE_INTEGER,
  tokens: Number.MAX_SAFE_INTEGER,
  micros: Number.MAX_SAFE_INTEGER,
};
const SHARED_BUDGET = {
  instance: NO_EXTRA_LIMIT,
  repository: NO_EXTRA_LIMIT,
  caller: NO_EXTRA_LIMIT,
  pullRequest: NO_EXTRA_LIMIT,
  provider: NO_EXTRA_LIMIT,
};

type RepositoryPolicy = CombinedPolicy["repositories"][number];

function restrictPolicy(raw: CombinedPolicy, repo?: RepositoryPolicy) {
  const { repositories: _repositories, ...policy } = raw;
  const daily = policy.useSharedBudget ? SHARED_BUDGET : policy.daily;
  const cap = daily.repository;
  const repository = {
    runs: lower(cap.runs, repo?.daily?.runs),
    tokens: lower(cap.tokens, repo?.daily?.tokens),
    micros: lower(cap.micros, repo?.daily?.micros),
  };
  return {
    ...policy,
    display: policy.display && repo?.display !== false,
    initial: policy.initial && repo?.initial !== false,
    updates: policy.updates && repo?.updates !== false,
    limits: restrictLimits(policy.limits, repo?.limits),
    daily: { ...daily, repository },
  };
}

function raisesLimit<Limits extends Record<string, number>>(
  previous: Limits,
  next: Limits,
) {
  return Object.entries(next).some(
    ([key, value]) => value > (previous[key] ?? 0),
  );
}

function widens(
  previous: EffectiveCombinedPolicy,
  next: EffectiveCombinedPolicy,
) {
  if (!next.display) {
    return false;
  }
  if (
    !previous.display ||
    (next.initial && !previous.initial) ||
    (next.updates && !previous.updates)
  ) {
    return true;
  }
  if (!next.initial && !next.updates) {
    return false;
  }
  if (
    previous.useSharedBudget === undefined &&
    next.useSharedBudget === false &&
    next.allowUnpricedSubscription &&
    !next.tariff
  ) {
    return true;
  }
  if (next.useSharedBudget && !previous.useSharedBudget) {
    return true;
  }
  if (next.useGenerator && !previous.useGenerator) {
    return true;
  }
  if (JSON.stringify(previous.route) !== JSON.stringify(next.route)) {
    return true;
  }
  if (next.allowUnpricedSubscription && !previous.allowUnpricedSubscription) {
    return true;
  }
  if (
    next.answerTokens > previous.answerTokens ||
    next.reasoningTokens > previous.reasoningTokens
  ) {
    return true;
  }
  if (JSON.stringify(previous.tariff) !== JSON.stringify(next.tariff)) {
    return true;
  }
  if (raisesLimit(previous.limits, next.limits)) {
    return true;
  }
  for (const scope of SCOPES) {
    if (raisesLimit(previous.daily[scope], next.daily[scope])) {
      return true;
    }
  }
  return false;
}

/** Compare effective permissions so removing a local restriction counts as a loosening. */
export function decideCombinedEffect(
  previous: CombinedPolicy | undefined,
  next: CombinedPolicy,
): SaveEffect {
  if (JSON.stringify(previous) === JSON.stringify(next)) {
    return SaveEffects.NEITHER;
  }
  if (!next.display) {
    return SaveEffects.TIGHTENING;
  }
  if (!previous?.display) {
    return SaveEffects.LOOSENING;
  }
  if (
    next.allRepositories &&
    (!previous.allRepositories ||
      widens(restrictPolicy(previous), restrictPolicy(next)))
  ) {
    return SaveEffects.LOOSENING;
  }
  const current = new Map(
    previous.repositories.map((repo) => [repo.repoId, repo]),
  );
  const proposed = new Map(
    next.repositories.map((repo) => [repo.repoId, repo]),
  );
  // Removing an exception restores the instance permissions in all-repository mode.
  for (const id of new Set([...current.keys(), ...proposed.keys()])) {
    const repo = proposed.get(id);
    if ((!repo && !next.allRepositories) || repo?.display === false) {
      continue;
    }
    const prior = current.get(id);
    // A named repository in a listed-only policy can also cover URL imports.
    if (previous.allRepositories && !next.allRepositories) {
      return SaveEffects.LOOSENING;
    }
    if (!prior && !previous.allRepositories) {
      return SaveEffects.LOOSENING;
    }
    if (widens(restrictPolicy(previous, prior), restrictPolicy(next, repo))) {
      return SaveEffects.LOOSENING;
    }
  }
  return SaveEffects.TIGHTENING;
}
