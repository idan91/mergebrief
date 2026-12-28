// Parser tests against realistic wire bodies: route tests that seed the query
// cache bypass the parser, so a shape drift would otherwise ship green.
import type {
  AllowedAccountCandidatesView,
  AllowedEntryAddedResponse,
  AllowedEntryRemovedResponse,
  AllowedListsView,
  AllowedPersonView,
  ConnectionView,
  ConnectionsView,
  DailyCapSavedResponse,
  DraftDebounceSavedResponse,
  GeneratorSavedResponse,
  InstanceConfigView,
  ListReposResponse,
  ProviderModelsView,
  SpendView,
  TrackerRemovedResponse,
  TrackerSavedResponse,
  TrackersView,
  TriggerConditionsPullsView,
  TriggerConditionsTryView,
  TriggerConditionsView,
} from "contract";
import { describe, expect, it } from "vitest";
import type { Equals } from "types/utils";
import type { z } from "zod/v4";

import { parseWithSchema } from "@web/utils/parse-with-schema";
import type { ReadsWireFields } from "@web/test/wire-fields";

import {
  allowedAccountCandidatesSchema,
  allowedEntryAddedSchema,
  allowedEntryRemovedSchema,
  allowedListsSchema,
  allowedPersonSchema,
  type explanationReadingSchema,
  connectionSchema,
  connectionsSchema,
  dailyCapSavedSchema,
  draftDebounceSavedSchema,
  generatorSavedSchema,
  instanceConfigSchema,
  type listReposSchema,
  providerModelsSchema,
  spendViewSchema,
  trackerRemovedSchema,
  trackerSavedSchema,
  trackersViewSchema,
  triedPullSchema,
  triggerConditionPullsSchema,
  triggerConditionsViewSchema,
} from "./schemas";
import type {
  ExplanationReading,
  ConnectionEntry,
  ConnectionsReadout,
  GeneratorSavedReceipt,
  TriedPull,
  InstanceConfigReadout,
  ProviderModelsPage,
} from "./types";

const WIRE_SPEND = {
  startedRuns: 37,
  cap: 50,
  dayStartedAt: "2026-10-19T00:00:00.000Z",
  resetsAt: "2026-10-20T00:00:00.000Z",
};

describe("spendViewSchema", () => {
  it("reads a capped Instance's spend", () => {
    const parsed = parseWithSchema(spendViewSchema, WIRE_SPEND);

    expect(parsed).toEqual({ ok: true, value: WIRE_SPEND });
  });

  it("reads an uncapped Instance without a cap", () => {
    const { cap: _cap, ...uncapped } = WIRE_SPEND;

    const parsed = parseWithSchema(spendViewSchema, uncapped);

    expect(parsed).toEqual({ ok: true, value: uncapped });
  });

  it("reads the day's large runs", () => {
    const withLarge = { ...WIRE_SPEND, largeRuns: { runs: 2, units: 12 } };

    const parsed = parseWithSchema(spendViewSchema, withLarge);

    expect(parsed).toEqual({ ok: true, value: withLarge });
  });

  it("rejects a body without the count", () => {
    const { startedRuns: _startedRuns, ...countless } = WIRE_SPEND;

    expect(parseWithSchema(spendViewSchema, countless).ok).toBe(false);
  });
});

const WIRE_INSTANCE_CONFIG = {
  revision: "12",
  generatorProviders: ["anthropic", "openai", "openrouter"],
  keys: [
    {
      key: "daily-cap",
      livesIn: "file",
      value: { type: "scalar", scalar: 50 },
    },
    {
      key: "operators",
      livesIn: "file",
      value: { type: "list", items: ["101"] },
    },
    {
      key: "anthropic-key",
      livesIn: "default",
      value: { type: "variable", variable: "ANTHROPIC_API_KEY" },
    },
    { key: "openai-key", livesIn: "file", value: { type: "withheld" } },
    { key: "model", livesIn: "default" },
    {
      key: "allowed-users",
      livesIn: "database",
      value: { type: "list", items: ["4100"] },
      leftover: "allowed.users",
    },
    {
      key: "openrouter-key",
      livesIn: "database",
      value: { type: "withheld" },
      leftover: "generator.apiKeyEnv",
      leftoverVariable: "OPENROUTER_API_KEY",
    },
  ],
};

describe("instanceConfigSchema", () => {
  it("reads every key with its value and where it lives", () => {
    const parsed = parseWithSchema(instanceConfigSchema, WIRE_INSTANCE_CONFIG);

    expect(parsed).toEqual({ ok: true, value: WIRE_INSTANCE_CONFIG });
  });

  it("reads an unknown location and value type, keeping the key", () => {
    const parsed = parseWithSchema(instanceConfigSchema, {
      revision: "12",
      generatorProviders: [],
      keys: [
        {
          key: "daily-cap",
          livesIn: "vault",
          value: { type: "encrypted", ciphertext: "x" },
        },
      ],
    });

    expect(parsed).toEqual({
      ok: true,
      value: {
        revision: "12",
        generatorProviders: [],
        keys: [
          { key: "daily-cap", livesIn: "unknown", value: { type: "unknown" } },
        ],
      },
    });
  });

  it("reads a key the server's environment sets", () => {
    const passphrase = {
      key: "settings-passphrase",
      livesIn: "environment",
      value: { type: "scalar", scalar: true },
    };

    const read = { revision: "12", generatorProviders: [], keys: [passphrase] };

    const parsed = parseWithSchema(instanceConfigSchema, read);

    expect(parsed).toEqual({ ok: true, value: read });
  });

  it("keeps an unknown key rather than failing the list", () => {
    const parsed = parseWithSchema(instanceConfigSchema, {
      revision: "12",
      generatorProviders: [],
      keys: [{ key: "host-weather", livesIn: "default" }],
    });

    expect(parsed).toEqual({
      ok: true,
      value: {
        revision: "12",
        generatorProviders: [],
        keys: [{ key: "unknown", livesIn: "default" }],
      },
    });
  });

  it("reads a generator provider this bundle predates as unknown", () => {
    const parsed = parseWithSchema(instanceConfigSchema, {
      ...WIRE_INSTANCE_CONFIG,
      generatorProviders: ["anthropic", "gemini", "claude-code"],
    });

    expect(parsed.ok && parsed.value.generatorProviders).toEqual([
      "anthropic",
      "unknown",
      "claude-code",
    ]);
  });

  it("rejects a body without the providers it runs", () => {
    const { generatorProviders: _providers, ...providerless } =
      WIRE_INSTANCE_CONFIG;

    expect(parseWithSchema(instanceConfigSchema, providerless).ok).toBe(false);
  });

  it("rejects a body without its keys or without its revision", () => {
    const { revision: _revision, ...unrevised } = WIRE_INSTANCE_CONFIG;

    expect(parseWithSchema(instanceConfigSchema, { revision: "12" }).ok).toBe(
      false,
    );
    expect(parseWithSchema(instanceConfigSchema, unrevised).ok).toBe(false);
  });
});

const WIRE_ALLOWED_LISTS = {
  revision: "7",
  users: [
    { id: "1", githubId: "6011223" },
    { id: "4", githubId: "4100", login: "cara" },
  ],
  accounts: [{ id: "3", githubId: "9000111" }],
};

describe("allowedListsSchema", () => {
  it("reads both lists, an entry copied from the file without a login", () => {
    const parsed = parseWithSchema(allowedListsSchema, WIRE_ALLOWED_LISTS);

    expect(parsed).toEqual({ ok: true, value: WIRE_ALLOWED_LISTS });
  });

  it("rejects a reading without its revision", () => {
    const { revision: _revision, ...unversioned } = WIRE_ALLOWED_LISTS;

    expect(parseWithSchema(allowedListsSchema, unversioned).ok).toBe(false);
  });
});

describe("allowedPersonSchema", () => {
  const WIRE_PERSON = {
    githubId: "4100",
    login: "cara",
    avatarUrl: "https://avatars.githubusercontent.com/u/4100",
  };

  it("reads a person with and without a display name", () => {
    const named = { ...WIRE_PERSON, name: "Cara Diaz" };

    expect(parseWithSchema(allowedPersonSchema, WIRE_PERSON)).toEqual({
      ok: true,
      value: WIRE_PERSON,
    });
    expect(parseWithSchema(allowedPersonSchema, named)).toEqual({
      ok: true,
      value: named,
    });
  });

  it("rejects a person without an id", () => {
    const { githubId: _githubId, ...nameless } = WIRE_PERSON;

    expect(parseWithSchema(allowedPersonSchema, nameless).ok).toBe(false);
  });
});

describe("allowedAccountCandidatesSchema", () => {
  it("reads each account the App is installed on, with or without an avatar", () => {
    const candidates = {
      accounts: [
        {
          githubId: "9000",
          login: "acme",
          avatarUrl: "https://avatars.githubusercontent.com/u/9000",
        },
        { githubId: "9100", login: "octo-org" },
      ],
    };

    expect(parseWithSchema(allowedAccountCandidatesSchema, candidates)).toEqual(
      { ok: true, value: candidates },
    );
  });

  it("rejects an account without a login", () => {
    const loginless = { accounts: [{ githubId: "9000" }] };

    expect(parseWithSchema(allowedAccountCandidatesSchema, loginless).ok).toBe(
      false,
    );
  });
});

describe("the allowed-list save answers", () => {
  it("reads an add's new revision and entry", () => {
    const added = {
      revision: "8",
      entry: { id: "5", githubId: "4100", login: "cara" },
    };

    expect(parseWithSchema(allowedEntryAddedSchema, added)).toEqual({
      ok: true,
      value: added,
    });
  });

  it("reads a removal's new revision and rejects a body without one", () => {
    expect(
      parseWithSchema(allowedEntryRemovedSchema, { revision: "9" }),
    ).toEqual({ ok: true, value: { revision: "9" } });
    expect(parseWithSchema(allowedEntryRemovedSchema, {}).ok).toBe(false);
  });
});

describe("the single-value save answers", () => {
  it("reads a saved cap as a number or as unlimited", () => {
    const capped = { revision: "13", value: 40 };
    const lifted = { revision: "14", value: "unlimited" };

    expect(parseWithSchema(dailyCapSavedSchema, capped)).toEqual({
      ok: true,
      value: capped,
    });
    expect(parseWithSchema(dailyCapSavedSchema, lifted)).toEqual({
      ok: true,
      value: lifted,
    });
  });

  it("rejects a saved cap that is another word, or has no revision", () => {
    const worded = { revision: "13", value: "plenty" };

    expect(parseWithSchema(dailyCapSavedSchema, worded).ok).toBe(false);
    expect(parseWithSchema(dailyCapSavedSchema, { value: 40 }).ok).toBe(false);
  });

  it("reads a saved draft wait as seconds or as none", () => {
    const waiting = { revision: "13", value: 90 };
    const off = { revision: "14", value: null };

    expect(parseWithSchema(draftDebounceSavedSchema, waiting)).toEqual({
      ok: true,
      value: waiting,
    });
    expect(parseWithSchema(draftDebounceSavedSchema, off)).toEqual({
      ok: true,
      value: off,
    });
  });

  it("rejects a saved draft wait with no value", () => {
    const valueless = { revision: "13" };

    expect(parseWithSchema(draftDebounceSavedSchema, valueless).ok).toBe(false);
  });
});

const WIRE_ACTIVE_CONNECTION = {
  id: "c0a8f2d4-1b9e-4c55-9f0e-6a1d2b3c4d5e",
  type: "anthropic",
  host: "api.anthropic.com",
  state: "active",
  lastFour: "4f2a",
  setBy: "4012345",
  setAt: "2026-12-03T10:12:00.000Z",
  lastCheckAt: "2026-12-10T09:00:00.000Z",
};

const WIRE_REJECTED_CONNECTION = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  type: "openai",
  host: "api.openai.com",
  state: "rejected",
  lastFour: "",
  setAt: "2026-12-10T08:58:00.000Z",
  lastCheckAt: "2026-12-10T08:59:00.000Z",
  lastCheckError: "Incorrect API key provided.",
};

describe("connectionsSchema", () => {
  it("reads every saved secret's row", () => {
    const wire = {
      connections: [WIRE_ACTIVE_CONNECTION, WIRE_REJECTED_CONNECTION],
    };

    expect(parseWithSchema(connectionsSchema, wire)).toEqual({
      ok: true,
      value: wire,
    });
  });

  it("reads a retired row with when it was retired", () => {
    const retired = {
      ...WIRE_ACTIVE_CONNECTION,
      state: "retired",
      retiredAt: "2026-12-10T07:00:00.000Z",
    };

    const parsed = parseWithSchema(connectionsSchema, {
      connections: [retired],
    });

    expect(parsed).toEqual({ ok: true, value: { connections: [retired] } });
  });

  it("reads a type and a state this bundle predates as unknown", () => {
    const later = {
      ...WIRE_ACTIVE_CONNECTION,
      type: "linear",
      state: "paused",
    };

    const parsed = parseWithSchema(connectionsSchema, { connections: [later] });

    expect(parsed).toEqual({
      ok: true,
      value: {
        connections: [{ ...later, type: "unknown", state: "unknown" }],
      },
    });
  });

  it("rejects a row without its last four characters", () => {
    const { lastFour: _lastFour, ...partial } = WIRE_ACTIVE_CONNECTION;

    const parsed = parseWithSchema(connectionsSchema, {
      connections: [partial],
    });

    expect(parsed.ok).toBe(false);
  });

  it("reads the row a save answers", () => {
    const pending = {
      ...WIRE_ACTIVE_CONNECTION,
      state: "pending",
      lastCheckAt: undefined,
    };
    const { lastCheckAt: _lastCheckAt, ...wire } = pending;

    expect(parseWithSchema(connectionSchema, wire)).toEqual({
      ok: true,
      value: wire,
    });
  });
});

const WIRE_MODELS = {
  provider: "anthropic",
  refreshedAt: "2026-12-10T09:00:00.000Z",
  hasList: true,
  total: 2,
  items: [
    {
      id: "claude-opus-5-5",
      displayName: "Claude Opus 5.5",
      releasedAt: "2026-11-01T00:00:00.000Z",
      lifecycle: "active",
      isLead: true,
    },
    { id: "claude-legacy", isLead: false },
  ],
  nextOffset: null,
};

describe("providerModelsSchema", () => {
  it("reads a page of stored models, keeping only what the field shows", () => {
    const parsed = parseWithSchema(providerModelsSchema, WIRE_MODELS);

    expect(parsed).toEqual({
      ok: true,
      value: {
        refreshedAt: "2026-12-10T09:00:00.000Z",
        hasList: true,
        items: [
          {
            id: "claude-opus-5-5",
            displayName: "Claude Opus 5.5",
            isLead: true,
          },
          { id: "claude-legacy", isLead: false },
        ],
        nextOffset: null,
      },
    });
  });

  it("reads a provider never checked, with no list", () => {
    const never = {
      ...WIRE_MODELS,
      refreshedAt: null,
      hasList: false,
      total: 0,
      items: [],
      nextOffset: null,
    };

    const parsed = parseWithSchema(providerModelsSchema, never);

    expect(parsed.ok && parsed.value.refreshedAt).toBeNull();
  });

  it("rejects a page whose rows carry no id", () => {
    const idless = { ...WIRE_MODELS, items: [{ isLead: true }] };

    expect(parseWithSchema(providerModelsSchema, idless).ok).toBe(false);
  });
});

describe("generatorSavedSchema", () => {
  it("reads the revision a saved choice answers", () => {
    const saved = {
      revision: "13",
      value: { provider: "openai", model: "gpt-5.2", effort: "high" },
    };

    expect(parseWithSchema(generatorSavedSchema, saved)).toEqual({
      ok: true,
      value: { revision: "13" },
    });
  });
});

describe("triggerConditionsViewSchema", () => {
  it("reads a stored block in the file's shape", () => {
    const view = {
      revision: "21",
      value: {
        readyForReview: "on",
        size: { changedLines: { max: 800 } },
        any: { ci: "required", labels: ["needs-brief"] },
      },
      unreadable: false,
    };

    expect(parseWithSchema(triggerConditionsViewSchema, view)).toEqual({
      ok: true,
      value: view,
    });
  });

  it("reads off, no block and an unreadable one", () => {
    const views = [
      { revision: "3", value: "off", unreadable: false },
      { revision: "3", value: null, unreadable: false },
      { revision: "3", value: null, unreadable: true },
    ];

    const parsed = views.map((view) =>
      parseWithSchema(triggerConditionsViewSchema, view),
    );
    expect(parsed.every((result) => result.ok)).toBe(true);
  });

  it("refuses a view with no unreadable flag", () => {
    const view = { revision: "3", value: "off" };

    expect(parseWithSchema(triggerConditionsViewSchema, view).ok).toBe(false);
  });
});

describe("triggerConditionPullsSchema", () => {
  it("reads the pull requests, a name or title not filled yet as null", () => {
    const view = {
      pulls: [
        {
          repoId: "7",
          prNumber: 12,
          repoSlug: "acme/web",
          title: "Fix the login flow",
          pushedAt: "2026-12-10T09:00:00Z",
        },
        {
          repoId: "8",
          prNumber: 3,
          repoSlug: null,
          title: null,
          pushedAt: "2026-12-09T09:00:00Z",
        },
      ],
    };

    expect(parseWithSchema(triggerConditionPullsSchema, view)).toEqual({
      ok: true,
      value: view,
    });
  });
});

describe("triedPullSchema", () => {
  const LABELS_UNMET = {
    kind: "labels",
    setBy: "instance",
    labels: ["needs-brief"],
  };

  it("reads a held head with each condition and what held it", () => {
    const view = {
      headSha: "abc1234",
      outcome: "held",
      conditions: [
        { kind: "ready-for-review", inAny: false, met: true, unmet: [] },
        { kind: "labels", inAny: true, met: false, unmet: [LABELS_UNMET] },
      ],
    };

    expect(parseWithSchema(triedPullSchema, view)).toEqual({
      ok: true,
      value: view,
    });
  });

  it("drops a kind it predates and reads a new outcome as unknown", () => {
    const view = {
      headSha: "abc1234",
      outcome: "deferred",
      conditions: [
        { kind: "moon-phase", inAny: false, met: false, unmet: [] },
        {
          kind: "labels",
          inAny: false,
          met: false,
          unmet: [{ kind: "moon-phase", setBy: "instance" }, LABELS_UNMET],
        },
      ],
    };

    expect(parseWithSchema(triedPullSchema, view)).toEqual({
      ok: true,
      value: {
        headSha: "abc1234",
        outcome: "unknown",
        conditions: [
          { kind: "labels", inAny: false, met: false, unmet: [LABELS_UNMET] },
        ],
      },
    });
  });
});

describe("trackersViewSchema", () => {
  it("drops an entry of a kind this bundle predates, keeping the rest", () => {
    const view = {
      revision: "7",
      siblingRepos: false,
      entries: [
        { id: "31", tracker: { kind: "linear", team: "ENG" } },
        { id: "32", tracker: { kind: "github" } },
      ],
    };

    expect(parseWithSchema(trackersViewSchema, view)).toEqual({
      ok: true,
      value: {
        revision: "7",
        siblingRepos: false,
        entries: [{ id: "32", tracker: { kind: "github" } }],
      },
    });
  });

  it("refuses a view without its revision", () => {
    const view = { siblingRepos: false, entries: [] };

    expect(parseWithSchema(trackersViewSchema, view).ok).toBe(false);
  });
});

describe("the tracker save answers", () => {
  it("reads an add or a change as the entry stored", () => {
    const answer = {
      revision: "8",
      entry: { id: "40", tracker: { kind: "github" } },
    };

    expect(parseWithSchema(trackerSavedSchema, answer)).toEqual({
      ok: true,
      value: answer,
    });
    expect(parseWithSchema(trackerSavedSchema, { revision: "8" }).ok).toBe(
      false,
    );
  });

  it("reads a removal as its revision", () => {
    expect(parseWithSchema(trackerRemovedSchema, { revision: "9" })).toEqual({
      ok: true,
      value: { revision: "9" },
    });
    expect(parseWithSchema(trackerRemovedSchema, {}).ok).toBe(false);
  });
});

const PINS = {
  reposMatchWire: true satisfies Equals<
    z.output<typeof listReposSchema>,
    ListReposResponse
  >,
  explanationMatchesReading: true satisfies Equals<
    z.output<typeof explanationReadingSchema>,
    ExplanationReading
  >,
  triggerConditionPullsMatchWire: true satisfies Equals<
    z.output<typeof triggerConditionPullsSchema>,
    TriggerConditionsPullsView
  >,
  triedPullMatchesView: true satisfies Equals<
    z.output<typeof triedPullSchema>,
    TriedPull
  >,
  triedPullReadsOnlyWireFields: true satisfies ReadsWireFields<
    z.output<typeof triedPullSchema>,
    TriggerConditionsTryView
  >,
  triggerConditionsViewMatchesWire: true satisfies Equals<
    z.output<typeof triggerConditionsViewSchema>,
    TriggerConditionsView
  >,
  generatorSavedMatchesReceipt: true satisfies Equals<
    z.output<typeof generatorSavedSchema>,
    GeneratorSavedReceipt
  >,
  generatorSavedReadsOnlyWireFields: true satisfies ReadsWireFields<
    z.output<typeof generatorSavedSchema>,
    GeneratorSavedResponse
  >,
  providerModelsMatchPage: true satisfies Equals<
    z.output<typeof providerModelsSchema>,
    ProviderModelsPage
  >,
  providerModelsReadOnlyWireFields: true satisfies ReadsWireFields<
    z.output<typeof providerModelsSchema>,
    ProviderModelsView
  >,
  connectionMatchesEntry: true satisfies Equals<
    z.output<typeof connectionSchema>,
    ConnectionEntry
  >,
  connectionReadsOnlyWireFields: true satisfies ReadsWireFields<
    z.output<typeof connectionSchema>,
    ConnectionView
  >,
  connectionsMatchReadout: true satisfies Equals<
    z.output<typeof connectionsSchema>,
    ConnectionsReadout
  >,
  connectionsReadOnlyWireFields: true satisfies ReadsWireFields<
    z.output<typeof connectionsSchema>,
    ConnectionsView
  >,
  instanceConfigMatchesReadout: true satisfies Equals<
    z.output<typeof instanceConfigSchema>,
    InstanceConfigReadout
  >,
  instanceConfigReadsOnlyWireFields: true satisfies ReadsWireFields<
    z.output<typeof instanceConfigSchema>,
    InstanceConfigView
  >,
  matchesWire: true satisfies Equals<
    z.output<typeof spendViewSchema>,
    SpendView
  >,
  readsOnlyWireFields: true satisfies ReadsWireFields<
    z.output<typeof spendViewSchema>,
    SpendView
  >,
  allowedListsMatchWire: true satisfies Equals<
    z.output<typeof allowedListsSchema>,
    AllowedListsView
  >,
  allowedPersonMatchesWire: true satisfies Equals<
    z.output<typeof allowedPersonSchema>,
    AllowedPersonView
  >,
  allowedAccountCandidatesMatchWire: true satisfies Equals<
    z.output<typeof allowedAccountCandidatesSchema>,
    AllowedAccountCandidatesView
  >,
  allowedEntryAddedMatchesWire: true satisfies Equals<
    z.output<typeof allowedEntryAddedSchema>,
    AllowedEntryAddedResponse
  >,
  allowedEntryRemovedMatchesWire: true satisfies Equals<
    z.output<typeof allowedEntryRemovedSchema>,
    AllowedEntryRemovedResponse
  >,
  dailyCapSavedMatchesWire: true satisfies Equals<
    z.output<typeof dailyCapSavedSchema>,
    DailyCapSavedResponse
  >,
  draftDebounceSavedMatchesWire: true satisfies Equals<
    z.output<typeof draftDebounceSavedSchema>,
    DraftDebounceSavedResponse
  >,
  trackersViewMatchesWire: true satisfies Equals<
    z.output<typeof trackersViewSchema>,
    TrackersView
  >,
  trackerSavedMatchesWire: true satisfies Equals<
    z.output<typeof trackerSavedSchema>,
    TrackerSavedResponse
  >,
  trackerRemovedMatchesWire: true satisfies Equals<
    z.output<typeof trackerRemovedSchema>,
    TrackerRemovedResponse
  >,
} as const;

void PINS;
