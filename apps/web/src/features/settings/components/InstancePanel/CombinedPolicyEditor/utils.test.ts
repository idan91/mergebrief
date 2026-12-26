import { expect, it } from "vitest";
import { Providers, Efforts } from "types/generator-config";
import { DISABLED_POLICY } from "./consts";
import type { PolicyDraft } from "./types";
import { restoreHiddenLimits } from "./utils";

it("restores only unfinished costs when a subscription becomes unpriced", () => {
  const saved: PolicyDraft = {
    ...DISABLED_POLICY,
    useSharedBudget: false,
    route: {
      provider: Providers.CLAUDE_CODE,
      model: "sonnet",
      effort: Efforts.HIGH,
    },
    tariff: { inputMicrosPerMillion: 100, outputMicrosPerMillion: 200 },
    repositories: [{ repoId: "101", daily: { micros: 750 } }],
  };
  const draft = {
    ...saved,
    daily: {
      ...saved.daily,
      instance: { runs: "", tokens: 10000, micros: "invalid" },
      caller: { runs: 2, tokens: 1000, micros: 100 },
    },
    repositories: [
      { repoId: "101", daily: { runs: 3, micros: "-1" } },
      { repoId: "102", daily: { micros: 200 } },
    ],
  };
  expect(restoreHiddenLimits(draft, saved)).toEqual(draft);
  const next = restoreHiddenLimits({ ...draft, tariff: undefined }, saved);
  expect(next.daily.instance).toEqual({ runs: "", tokens: 10000, micros: 0 });
  expect(next.daily.caller).toEqual(draft.daily.caller);
  expect(next.repositories).toEqual([
    { repoId: "101", daily: { runs: 3, micros: 750 } },
    { repoId: "102", daily: { micros: 200 } },
  ]);
});
