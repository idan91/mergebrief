import { describe, expect, it } from "vitest";
import { Efforts, Providers } from "types/generator-config";
import {
  EXPLANATION_SETTING_KEY,
  ExplanationModes,
  explanationPolicySchema,
  decideExplanationEffect,
  isExplanationTurnedOff,
  MAX_REPOSITORIES,
  countExplanationRuns,
  quoteExplanation,
  readExplanationPolicy,
  type ExplanationPolicy,
} from "../../../src/explanation/policy";

const route = {
  provider: Providers.OPENAI,
  model: "gpt-6.3-astra",
  effort: Efforts.MEDIUM,
} as const;
const onDemand: ExplanationPolicy = {
  mode: ExplanationModes.ON_DEMAND,
  allRepositories: false,
  repositories: ["42"],
  route,
};
const generator = {
  provider: Providers.CLAUDE_CODE,
  model: "claude-opus-5-5",
  effort: Efforts.HIGH,
};
const listed = { repoId: "42", installed: false };

function read(
  policy: unknown,
  repository = listed,
  saved: unknown = generator,
) {
  const settings = new Map<string, unknown>([
    [EXPLANATION_SETTING_KEY, policy],
    ["generator", saved],
  ]);
  return readExplanationPolicy(settings, repository);
}

describe("reading the policy for a repository", () => {
  it("offers nothing while it is off, unset or unreadable", () => {
    expect(read({ ...onDemand, mode: ExplanationModes.OFF })).toBeUndefined();
    expect(readExplanationPolicy(new Map(), listed)).toBeUndefined();
    expect(read({ ...onDemand, display: true })).toBeUndefined();
  });

  it("tells explanations nobody turned on from a value it cannot read", () => {
    const isOff = (policy: unknown) =>
      isExplanationTurnedOff(new Map([[EXPLANATION_SETTING_KEY, policy]]));

    expect(isExplanationTurnedOff(new Map())).toBe(true);
    expect(isOff({ ...onDemand, mode: ExplanationModes.OFF })).toBe(true);
    expect(isOff({ ...onDemand, repositories: [] })).toBe(false);
    expect(isOff({ ...onDemand, display: true })).toBe(false);
  });

  it("covers only the listed repositories", () => {
    expect(read(onDemand)).toEqual({
      mode: "on-demand",
      allRepositories: false,
      route,
    });
    expect(read(onDemand, { repoId: "43", installed: true })).toBeUndefined();
  });

  it("covers every repository with the GitHub App and no other", () => {
    const all = { ...onDemand, allRepositories: true };
    const other = { repoId: "43", installed: true };
    expect(read(all, other)?.mode).toBe("on-demand");
    expect(read(all, { ...other, installed: false })).toBeUndefined();
    expect(read(all, listed)).toBeUndefined();
  });

  it("follows the brief generator when it names no route", () => {
    const { route: _route, ...following } = onDemand;
    expect(read(following)?.route).toEqual(generator);
    expect(read(onDemand)?.route).toEqual(route);
  });

  it("keeps saved answers readable while the generator cannot be read", () => {
    const { route: _route, ...following } = onDemand;
    const policy = read(following, listed, {});
    expect(policy).toEqual({ mode: "on-demand", allRepositories: false });
    expect(quoteExplanation(policy, 100)).toEqual({
      ok: false,
      error: "unavailable",
    });
  });
});

describe("the stored shape", () => {
  it.each([
    { ...onDemand, repositories: ["42", "42"] },
    { ...onDemand, repositories: ["octo/hello"] },
    { ...onDemand, mode: "always" },
    { ...onDemand, allRepositories: undefined },
    { ...onDemand, route: { ...route, model: "--flag" } },
    { ...onDemand, daily: {} },
    {
      ...onDemand,
      repositories: Array.from({ length: MAX_REPOSITORIES + 1 }, (_, index) =>
        String(index + 1),
      ),
    },
  ])("refuses an invalid policy", (value) => {
    expect(explanationPolicySchema.safeParse(value).success).toBe(false);
  });
});

describe("the limits of one request", () => {
  it("quotes the fixed output allowance and deadline", () => {
    expect(quoteExplanation(read(onDemand), 700)).toEqual({
      ok: true,
      value: { inputTokens: 700, maxOutputTokens: 16_000, timeoutMs: 300_000 },
    });
  });

  it("refuses an input one token over the limit", () => {
    const policy = read(onDemand);
    expect(quoteExplanation(policy, 400_000).ok).toBe(true);
    expect(quoteExplanation(policy, 400_001)).toEqual({
      ok: false,
      error: "input-limit",
    });
  });

  it("gives an explanation in parts the limit of each part and more time", () => {
    const policy = read(onDemand);
    expect(quoteExplanation(policy, 1_200_000, 3)).toEqual({
      ok: true,
      value: {
        inputTokens: 1_200_000,
        maxOutputTokens: 16_000,
        timeoutMs: 600_000,
      },
    });
    expect(quoteExplanation(policy, 1_200_001, 3).ok).toBe(false);
  });

  it("needs one more run than it has parts", () => {
    expect([undefined, 1, 2, 40].map(countExplanationRuns)).toEqual([
      1, 1, 3, 41,
    ]);
  });

  it.each([0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "refuses an unmeasured input of %s",
    (inputTokens) => {
      expect(quoteExplanation(read(onDemand), inputTokens).ok).toBe(false);
    },
  );

  it("refuses a repository the policy does not cover", () => {
    expect(quoteExplanation(undefined, 700)).toEqual({
      ok: false,
      error: "disabled",
    });
  });
});

describe("which saves need the passphrase", () => {
  const off = { ...onDemand, mode: ExplanationModes.OFF };
  const automatic = { ...onDemand, mode: ExplanationModes.AUTOMATIC };
  const all = { ...onDemand, allRepositories: true };
  const { route: _route, ...following } = onDemand;

  it.each([
    ["turning it on", undefined, onDemand],
    ["turning it back on", off, onDemand],
    ["moving to automatic", onDemand, automatic],
    [
      "adding a repository",
      onDemand,
      { ...onDemand, repositories: ["42", "7"] },
    ],
    ["swapping a repository", onDemand, { ...onDemand, repositories: ["7"] }],
    ["covering all repositories", onDemand, all],
    // A named repository also covers pull requests imported by URL.
    ["naming repositories after covering all", all, onDemand],
    ["choosing another model", onDemand, following],
    ["following the generator", following, onDemand],
  ])("%s loosens", (_name, previous, next) => {
    expect(decideExplanationEffect(previous, next)).toBe("loosening");
  });

  it.each([
    ["turning it off", automatic, off],
    ["saving it off for the first time", undefined, off],
    ["leaving automatic", automatic, onDemand],
    ["removing a repository", onDemand, { ...onDemand, repositories: [] }],
    ["covering none after all", all, { ...onDemand, repositories: [] }],
    [
      "turning it off with another model",
      onDemand,
      { ...following, mode: off.mode },
    ],
  ])("%s tightens", (_name, previous, next) => {
    expect(decideExplanationEffect(previous, next)).toBe("tightening");
  });

  it("does nothing for the same policy", () => {
    expect(decideExplanationEffect(onDemand, { ...onDemand })).toBe("neither");
  });
});
