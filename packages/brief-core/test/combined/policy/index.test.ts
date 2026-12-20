import { describe, expect, it } from "vitest";
import { Efforts, Providers } from "types/generator-config";
import {
  readCombinedPolicy,
  decideCombinedEffect,
  quoteCombined,
  type CombinedMeter,
  type CombinedRequest,
} from "../../../src/combined/policy";

const caps = { runs: 10, tokens: 10_000, micros: 5_000 };
const route = {
  provider: Providers.OPENAI,
  model: "gpt-6.3-astra",
  effort: Efforts.MEDIUM,
} as const;
const limits = {
  inputTokens: 700,
  outputTokens: 300,
  totalTokens: 1_000,
  timeoutMs: 8000,
};
const policy = {
  display: true,
  initial: true,
  updates: false,
  route,
  limits,
  answerTokens: 200,
  reasoningTokens: 100,
  tariff: {
    inputMicrosPerMillion: 2_000_000,
    outputMicrosPerMillion: 5_000_000,
  },
  allowUnpricedSubscription: false,
  daily: {
    instance: caps,
    repository: caps,
    caller: caps,
    pullRequest: caps,
    provider: caps,
  },
  repositories: [{ repoId: "42" }],
};
const empty = { runs: 0, tokens: 0, micros: 0 };
const meter: CombinedMeter = {
  instance: empty,
  repository: empty,
  caller: empty,
  pullRequest: empty,
  provider: empty,
};
const request: CombinedRequest = {
  inputTokens: 700,
  update: false,
  meter,
  transport: {
    ...route,
    limits,
    singleAttempt: true,
    inclusiveOutput: true,
    hardDeadline: true,
    subscription: false,
  },
};

describe("Combined policy", () => {
  it("disables generation unless the instance and repository allow it", () => {
    for (const value of [
      undefined,
      {},
      { ...policy, initial: false },
      { ...policy, repositories: [] },
    ]) {
      const reading = readCombinedPolicy(value, "42");
      expect(quoteCombined(reading, request)).toEqual({
        ok: false,
        error: "disabled",
      });
    }
  });

  it("reserves the entire output including reasoning only once", () => {
    expect(quoteCombined(readCombinedPolicy(policy, "42"), request)).toEqual({
      ok: true,
      value: {
        inputTokens: 700,
        maxOutputTokens: 300,
        totalTokens: 1000,
        timeoutMs: 8000,
        reservedMicros: 2900,
      },
    });
  });
});

function decide(value: unknown, input: CombinedRequest = request) {
  return quoteCombined(readCombinedPolicy(value, "42", undefined, true), input);
}

describe("independent request limits", () => {
  it.each([
    ["inputTokens", 699, "input-limit"],
    ["outputTokens", 299, "output-limit"],
    ["totalTokens", 999, "total-limit"],
  ] as const)(
    "refuses one token over %s at each authority",
    (key, limit, error) => {
      const lower = { ...limits, [key]: limit };
      const refused = { ok: false, error };
      expect(decide({ ...policy, limits: lower })).toEqual(refused);
      expect(
        decide({ ...policy, repositories: [{ repoId: "42", limits: lower }] }),
      ).toEqual(refused);
      expect(
        decide(policy, {
          ...request,
          transport: { ...request.transport, limits: lower },
        }),
      ).toEqual(refused);
    },
  );

  it("allows narrowing but never lets the repository lift a ceiling", () => {
    const repositories = [
      {
        repoId: "42",
        initial: true,
        updates: true,
        display: true,
        limits: { inputTokens: 800, timeoutMs: 2000 },
      },
    ];
    const narrowed = { ...policy, repositories };
    expect(decide(narrowed)).toMatchObject({
      ok: true,
      value: { timeoutMs: 2000 },
    });
    expect(decide(narrowed, { ...request, update: true })).toEqual({
      ok: false,
      error: "disabled",
    });
    expect(decide({ ...narrowed, initial: false })).toEqual({
      ok: false,
      error: "disabled",
    });
    expect(decide({ ...narrowed, display: false })).toEqual({
      ok: false,
      error: "disabled",
    });
    expect(decide(narrowed, { ...request, inputTokens: 701 })).toEqual({
      ok: false,
      error: "input-limit",
    });
    expect(
      decide({ ...narrowed, repositories: [{ repoId: "42", initial: false }] }),
    ).toEqual({ ok: false, error: "disabled" });
  });

  it("keeps saved display independent of initial and update requests", () => {
    const read = readCombinedPolicy(
      { ...policy, initial: false, updates: true },
      "42",
    );
    expect(read?.display).toBe(true);
    expect(quoteCombined(read, request).ok).toBe(false);
    expect(quoteCombined(read, { ...request, update: true }).ok).toBe(true);
  });

  it("declines unbounded transports and applies the shorter deadline", () => {
    for (const key of ["singleAttempt", "inclusiveOutput", "hardDeadline"]) {
      const transport = { ...request.transport, [key]: false };
      expect(decide(policy, { ...request, transport })).toEqual({
        ok: false,
        error: "unavailable",
      });
    }
    const transport = {
      ...request.transport,
      limits: { ...limits, timeoutMs: 500 },
    };
    expect(decide(policy, { ...request, transport })).toMatchObject({
      ok: true,
      value: { timeoutMs: 500 },
    });
  });

  it("refuses invalid, ambiguous or unsafe numeric inputs", () => {
    for (const invalid of [
      { ...policy, repositories: [{ repoId: "42" }, { repoId: "42" }] },
      { ...policy, route: { ...route, model: "--flag" } },
      { ...policy, display: "true" },
      { ...policy, tariff: { ...policy.tariff, inputMicrosPerMillion: 0 } },
    ]) {
      expect(readCombinedPolicy(invalid, "42")).toBeUndefined();
    }
    for (const inputTokens of [
      0,
      -1,
      0.5,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      expect(decide(policy, { ...request, inputTokens }).ok).toBe(false);
    }
  });
});

describe("daily limits including outstanding reservations", () => {
  it.each([
    "instance",
    "repository",
    "caller",
    "pullRequest",
    "provider",
  ] as const)("holds the last unit at %s", (scope) => {
    const last = { runs: 9, tokens: 9000, micros: 2100 };
    const measured = { ...request, meter: { ...meter, [scope]: last } };
    expect(decide(policy, measured).ok).toBe(true);
    for (const key of ["runs", "tokens", "micros"] as const) {
      const used = { ...last, [key]: last[key] + 1 };
      expect(
        decide(policy, { ...request, meter: { ...meter, [scope]: used } }),
      ).toEqual({ ok: false, error: "budget" });
    }
  });

  it("requires explicit subscription permission with bounded usage", () => {
    const { tariff, ...unpriced } = policy;
    const configured = { ...route, provider: Providers.CLAUDE_CODE };
    const allowed = {
      ...unpriced,
      route: configured,
      allowUnpricedSubscription: true,
    };
    const subscription = {
      ...request,
      transport: { ...request.transport, ...configured, subscription: true },
    };
    expect(decide({ ...unpriced, route: configured }, subscription)).toEqual({
      ok: false,
      error: "price-unknown",
    });
    expect(decide({ ...allowed, route })).toEqual({
      ok: false,
      error: "price-unknown",
    });
    expect(decide(allowed, subscription)).toEqual({
      ok: true,
      value: {
        inputTokens: 700,
        maxOutputTokens: 300,
        totalTokens: 1000,
        timeoutMs: 8000,
      },
    });
    expect(
      decide(
        {
          ...allowed,
          daily: { ...policy.daily, caller: { ...caps, tokens: 999 } },
        },
        subscription,
      ).ok,
    ).toBe(false);
    expect(tariff).toBeDefined();
  });

  it("rounds up a fractional micro and rejects impossible charges", () => {
    const tariff = { inputMicrosPerMillion: 1, outputMicrosPerMillion: 1 };
    expect(decide({ ...policy, tariff })).toMatchObject({
      value: { reservedMicros: 1 },
    });
    expect(
      decide({
        ...policy,
        tariff: { ...tariff, inputMicrosPerMillion: Number.MAX_SAFE_INTEGER },
      }),
    ).toEqual({ ok: false, error: "budget" });
  });

  it("respects the repository's tighter or zero daily caps", () => {
    const repositories = [{ repoId: "42", daily: { runs: 0 } }];
    expect(decide({ ...policy, repositories })).toEqual({
      ok: false,
      error: "budget",
    });
  });
});

describe("permitted generator routes", () => {
  it.each(Object.values(Providers))(
    "binds the quote to the chosen %s model and effort",
    (provider) => {
      const chosen = {
        provider,
        model: "vendor/model-42",
        effort: Efforts.HIGH,
      };
      const config = {
        ...policy,
        route: chosen,
        allowUnpricedSubscription: true,
      };
      const subscription =
        provider === Providers.CLAUDE_CODE ||
        provider === Providers.CODEX ||
        provider === Providers.CURSOR;
      const transport = { ...request.transport, ...chosen, subscription };
      expect(decide(config, { ...request, transport }).ok).toBe(true);
      expect(
        decide(config, {
          ...request,
          transport: { ...transport, model: "another" },
        }).ok,
      ).toBe(false);
      expect(
        decide(config, {
          ...request,
          transport: { ...transport, effort: Efforts.LOW },
        }).ok,
      ).toBe(false);
      expect(
        decide(config, {
          ...request,
          transport: { ...transport, subscription: !subscription },
        }).ok,
      ).toBe(false);
      expect(
        decide(
          { ...config, allowUnpricedSubscription: false },
          { ...request, transport },
        ).ok,
      ).toBe(!subscription);
    },
  );
});

it("follows a saved generator without reusing prices for a new model", () => {
  const inherited = { ...policy, useGenerator: true };
  const generator = { ...route, model: "different", effort: "high" };
  const settings = new Map([["generator", generator]]);
  expect(readCombinedPolicy(inherited, "42", settings)).toMatchObject({
    route: generator,
    initial: false,
    display: true,
  });
  expect(readCombinedPolicy(inherited, "42", settings)?.tariff).toBeUndefined();
  expect(readCombinedPolicy(policy, "42", settings)?.route).toEqual(route);
});

it("follows changes to a subscription and keeps the approved limits", () => {
  const { tariff: _tariff, ...unpriced } = policy;
  const inherited = {
    ...unpriced,
    useGenerator: true,
    allowUnpricedSubscription: true,
    route: { ...route, provider: "claude-code" },
  };
  const generator = {
    provider: "codex",
    model: "gpt-6.3-astra",
    effort: "high",
  };
  const settings = new Map([["generator", generator]]);
  expect(readCombinedPolicy(inherited, "42", settings)).toMatchObject({
    route: generator,
    initial: true,
    daily: policy.daily,
  });
  expect(
    readCombinedPolicy(inherited, "42", new Map([["generator", {}]])),
  ).toMatchObject({ display: true, initial: false });
});

describe("shared daily generation budget", () => {
  const shared = { ...policy, useSharedBudget: true, daily: meter };
  it("keeps prices and repository limits with a shared budget", () => {
    expect(decide(shared)).toMatchObject({
      ok: true,
      value: { reservedMicros: 2900 },
    });
    expect(decide({ ...shared, useSharedBudget: false }).ok).toBe(false);
    expect(decide({ ...policy, daily: meter }).ok).toBe(false);
    expect(decide({ ...shared, tariff: undefined }).ok).toBe(false);
    for (const daily of [{ runs: 0 }, { tokens: 999 }, { micros: 2899 }]) {
      expect(
        decide({ ...shared, repositories: [{ repoId: "42", daily }] }),
      ).toEqual({ ok: false, error: "budget" });
    }
  });

  it("requires authorization to remove extra limits on an active policy", () => {
    expect(decideCombinedEffect(policy, shared)).toBe("loosening");
    expect(decideCombinedEffect(shared, policy)).toBe("tightening");
  });

  it("uses only run and token limits on an explicitly unpriced subscription", () => {
    const chosen = { ...route, provider: Providers.CLAUDE_CODE };
    const custom = {
      ...policy,
      useSharedBudget: false,
      route: chosen,
      tariff: undefined,
      allowUnpricedSubscription: true,
      daily: { ...policy.daily, instance: { ...caps, micros: 0 } },
    };
    const input = {
      ...request,
      transport: { ...request.transport, ...chosen, subscription: true },
    };
    const { useSharedBudget: _mode, ...legacy } = custom;
    expect(decide(legacy, input).ok).toBe(false);
    expect(decideCombinedEffect(legacy, custom)).toBe("loosening");
    expect(decide(custom, input).ok).toBe(true);
    expect(
      decide({ ...custom, allowUnpricedSubscription: false }, input).ok,
    ).toBe(false);
    expect(decide({ ...custom, daily: meter }, input).ok).toBe(false);
    expect(decide({ ...custom, tariff: policy.tariff }, input).ok).toBe(false);
  });
});

describe("repository scope", () => {
  const all = { ...policy, allRepositories: true, repositories: [] };
  const hidden = { ...all, repositories: [{ repoId: "42", display: false }] };
  const limited = {
    ...all,
    repositories: [{ repoId: "42", daily: { runs: 0 } }],
  };

  it("only includes unlisted repositories after explicit opt-in", () => {
    expect(decide(all).ok).toBe(true);
    expect(readCombinedPolicy(policy, "999")).toBeUndefined();
    expect(
      readCombinedPolicy({ ...all, allRepositories: false }, "999"),
    ).toBeUndefined();
    expect(readCombinedPolicy(all, "999")).toBeUndefined();
    expect(readCombinedPolicy(limited, "42")).toBeUndefined();
    expect(readCombinedPolicy(policy, "42")?.display).toBe(true);
    expect(readCombinedPolicy(all, "999", undefined, false)).toBeUndefined();
    expect(readCombinedPolicy(all, "999", undefined, true)?.initial).toBe(true);
    expect(readCombinedPolicy(all, "invalid", undefined, true)).toBeUndefined();
    expect(
      readCombinedPolicy({ ...all, allRepositories: "yes" }, "42"),
    ).toBeUndefined();
  });

  it("enforces exceptions and instance permissions for all repositories", () => {
    expect(decide(hidden)).toEqual({ ok: false, error: "disabled" });
    expect(decide(limited)).toEqual({ ok: false, error: "budget" });
    expect(decide({ ...all, initial: false }).ok).toBe(false);
    expect(readCombinedPolicy(hidden, "101", undefined, true)?.display).toBe(
      true,
    );
  });

  it("requires approval to cover more repositories or lift an exception", () => {
    expect(decideCombinedEffect(policy, all)).toBe("loosening");
    expect(decideCombinedEffect(all, { ...policy, repositories: [] })).toBe(
      "tightening",
    );
    expect(decideCombinedEffect(all, policy)).toBe("loosening");
    expect(decideCombinedEffect(hidden, all)).toBe("loosening");
    expect(decideCombinedEffect(limited, all)).toBe("loosening");
    expect(decideCombinedEffect(all, hidden)).toBe("tightening");
    expect(decideCombinedEffect(hidden, policy)).toBe("loosening");
    expect(
      decideCombinedEffect(all, {
        ...all,
        limits: { ...limits, timeoutMs: 9000 },
      }),
    ).toBe("loosening");
  });
});
