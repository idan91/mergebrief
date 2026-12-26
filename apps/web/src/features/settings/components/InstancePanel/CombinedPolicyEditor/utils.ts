import { isSubscriptionProvider } from "brief-core/combined-policy";
import { SCOPES, USAGE } from "./consts";
import type { PolicyDraft } from "./types";

export function restoreHiddenLimits(
  next: PolicyDraft,
  original: PolicyDraft,
): PolicyDraft {
  const { provider } = next.route;
  const unpriced =
    provider !== undefined && isSubscriptionProvider(provider) && !next.tariff;
  if (!next.useSharedBudget && !unpriced) {
    return next;
  }

  const daily = { ...next.daily };
  for (const scope of SCOPES) {
    for (const field of USAGE) {
      const hidden = next.useSharedBudget || field === "micros";
      if (hidden && typeof daily[scope][field] === "string") {
        daily[scope] = {
          ...daily[scope],
          [field]: original.daily[scope][field],
        };
      }
    }
  }

  const unfinishedCosts =
    unpriced &&
    next.repositories.some((row) => typeof row.daily?.micros === "string");
  if (!unfinishedCosts) {
    return { ...next, daily };
  }

  const repositories = next.repositories.map((row) => {
    if (typeof row.daily?.micros !== "string") {
      return row;
    }
    const saved = original.repositories.find(
      (item) => item.repoId === row.repoId,
    );
    return { ...row, daily: { ...row.daily, micros: saved?.daily?.micros } };
  });
  return { ...next, daily, repositories };
}
