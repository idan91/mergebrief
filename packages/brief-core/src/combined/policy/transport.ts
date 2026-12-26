import { isSubscriptionProvider } from "./subscription";
import { OPENAI_COMBINED_ROUTE } from "generators/combined-body";
import type { CombinedRequest, EffectiveCombinedPolicy } from "./types";

export function isLegacyCombinedRoute(
  route: EffectiveCombinedPolicy["route"],
): boolean {
  const measured = OPENAI_COMBINED_ROUTE.transport;
  return (
    route.provider === measured.provider &&
    route.model === measured.model &&
    route.effort === measured.effort
  );
}

export function resolveCombinedTransport(
  policy: EffectiveCombinedPolicy,
): CombinedRequest["transport"] {
  const { route, limits } = policy;
  const subscription = isSubscriptionProvider(route.provider);
  const measured = OPENAI_COMBINED_ROUTE.transport;
  const standard =
    route.provider === measured.provider && route.model === measured.model;
  return {
    ...route,
    limits: standard ? measured.limits : limits,
    singleAttempt: true,
    inclusiveOutput: !subscription,
    hardDeadline: true,
    subscription,
  };
}
