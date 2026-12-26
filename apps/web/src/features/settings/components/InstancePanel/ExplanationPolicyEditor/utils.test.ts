import {
  ExplanationModes,
  explanationPolicySchema,
  type ExplanationPolicy,
} from "brief-core/explanation-policy";
import { Efforts, Providers } from "types/generator-config";
import { describe, expect, it } from "vitest";

import { appI18n } from "@web/i18n/I18nProvider";
import { UNSET_POLICY } from "./consts";
import type { PolicyDraft } from "./types";
import {
  describeModel,
  describePolicy,
  describeRepositoryChange,
  findDraftProblem,
  findNote,
  isSamePolicy,
  parsePolicyDraft,
  toPolicyDraft,
  toRouteDraft,
} from "./utils";

const GENERATOR = {
  provider: Providers.CLAUDE_CODE,
  model: "sonnet",
  effort: Efforts.HIGH,
};
const ROUTE = {
  provider: Providers.OPENAI,
  model: "gpt-6.3-astra",
  effort: Efforts.LOW,
};
const LISTED: ExplanationPolicy = {
  mode: ExplanationModes.ON_DEMAND,
  allRepositories: false,
  repositories: ["101", "102"],
};
const FOLLOWS = { hasGenerator: true, searching: false };

function makeDraft(change: Partial<PolicyDraft> = {}): PolicyDraft {
  return { ...toPolicyDraft(LISTED, toRouteDraft(GENERATOR)), ...change };
}

describe("toRouteDraft", () => {
  it("names the default model of a generator that has none saved", () => {
    const route = toRouteDraft({ provider: Providers.ANTHROPIC });
    expect(route.model).not.toBe("");
  });

  it("offers no provider when the generator cannot be read", () => {
    expect(toRouteDraft(undefined)).toEqual({
      provider: undefined,
      model: "",
      effort: Efforts.MEDIUM,
    });
  });
});

describe("parsePolicyDraft", () => {
  it("saves no route while the draft follows the generator", () => {
    expect(parsePolicyDraft(makeDraft())).toEqual({ ok: true, value: LISTED });
  });

  it("saves the route a draft names for itself", () => {
    const draft = makeDraft({ followsGenerator: false, route: ROUTE });
    expect(parsePolicyDraft(draft)).toEqual({
      ok: true,
      value: { ...LISTED, route: ROUTE },
    });
  });

  it("refuses a model the server refuses", () => {
    const route = { ...ROUTE, model: "-flag" };
    const draft = makeDraft({ followsGenerator: false, route });
    expect(parsePolicyDraft(draft)).toEqual({ ok: false });
  });

  it("lets Off save over an unfinished route", () => {
    const route = { ...ROUTE, model: "" };
    const draft = makeDraft({
      mode: ExplanationModes.OFF,
      followsGenerator: false,
      route,
    });
    expect(parsePolicyDraft(draft)).toEqual({
      ok: true,
      value: { ...LISTED, mode: ExplanationModes.OFF },
    });
  });
});

describe("isSamePolicy", () => {
  it("reads the listed repositories as a set", () => {
    const reordered = { ...LISTED, repositories: ["102", "101"] };
    expect(isSamePolicy(LISTED, reordered)).toBe(true);
    expect(isSamePolicy(LISTED, { ...LISTED, repositories: ["101"] })).toBe(
      false,
    );
  });

  it("tells a followed generator from the same model named by hand", () => {
    expect(isSamePolicy(LISTED, { ...LISTED, route: GENERATOR })).toBe(false);
  });
});

describe("findDraftProblem", () => {
  it.each([
    {
      name: "no repository is listed",
      draft: makeDraft({ repositories: [] }),
      context: FOLLOWS,
      problem: "instance.explanation.problem.noRepository",
    },
    {
      name: "the search holds text that picked nothing",
      draft: makeDraft(),
      context: { ...FOLLOWS, searching: true },
      problem: "instance.explanation.problem.searching",
    },
    {
      name: "there is no generator to follow",
      draft: makeDraft(),
      context: { ...FOLLOWS, hasGenerator: false },
      problem: "instance.explanation.problem.noGenerator",
    },
    {
      name: "the model is missing",
      draft: makeDraft({
        followsGenerator: false,
        route: { ...ROUTE, model: "" },
      }),
      context: FOLLOWS,
      problem: "instance.explanation.problem.route",
    },
  ])("says why it cannot save when $name", ({ draft, context, problem }) => {
    expect(findDraftProblem(draft, context)).toBe(problem);
  });

  it("asks nothing of a draft that turns explanations off", () => {
    const draft = makeDraft({ mode: ExplanationModes.OFF, repositories: [] });
    const context = { hasGenerator: false, searching: true };
    expect(findDraftProblem(draft, context)).toBeUndefined();
  });
});

describe("describePolicy", () => {
  it("names the mode, the repositories and the model that runs", () => {
    expect(describePolicy(appI18n.t, LISTED, GENERATOR)).toBe(
      "on demand for 2 repositories with Claude Code, sonnet, high effort",
    );
    const automatic = {
      ...LISTED,
      mode: ExplanationModes.AUTOMATIC,
      allRepositories: true,
      route: ROUTE,
    };
    expect(describePolicy(appI18n.t, automatic, GENERATOR)).toBe(
      "automatic for all repositories with OpenAI, gpt-6.3-astra, low effort",
    );
    expect(describePolicy(appI18n.t, UNSET_POLICY, GENERATOR)).toBe("off");
  });
});

describe("describeRepositoryChange", () => {
  it("lists the repositories a swap adds and removes", () => {
    const next = { ...LISTED, repositories: ["101", "103"] };
    const change = describeRepositoryChange(
      appI18n.t,
      LISTED,
      next,
      (repoId) => `acme/${repoId}`,
    );
    expect(change?.lines).toEqual([
      { id: "added:103", text: "acme/103", mark: "new" },
      { id: "removed:102", text: "acme/102", mark: "removed" },
    ]);
  });
});

it("starts from a policy the server accepts", () => {
  expect(explanationPolicySchema.parse(UNSET_POLICY)).toEqual(UNSET_POLICY);
});

describe("findNote", () => {
  const quiet = { syncing: false, problem: undefined };

  it("says what one explanation costs unless explanations are off", () => {
    expect(findNote(makeDraft(), quiet)).toBe("instance.explanation.runNote");
    const off = makeDraft({ mode: ExplanationModes.OFF });
    expect(findNote(off, quiet)).toBeUndefined();
  });

  it("says why Save is off before the cost", () => {
    const problem = "instance.explanation.problem.noRepository";
    expect(findNote(makeDraft(), { syncing: false, problem })).toBe(problem);
    expect(findNote(makeDraft(), { syncing: true, problem })).toBe(
      "instance.explanation.loading",
    );
  });
});

describe("describeModel", () => {
  const { t } = appI18n;

  it("names the brief model only while explanations follow it", () => {
    expect(describeModel(t, true, GENERATOR)).toContain("Claude Code, sonnet");
    expect(describeModel(t, false, GENERATOR)).not.toContain("Claude Code");
  });

  it("names no model when the brief generator cannot be read", () => {
    expect(describeModel(t, true, undefined)).toBe(
      "Same provider and model as briefs.",
    );
  });
});
