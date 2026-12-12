// Parser tests against realistic wire bodies: route tests that seed the query
// cache bypass the parser, so a shape drift would otherwise ship green.
import type {
  AllowedAccountCandidatesView,
  AllowedEntryAddedResponse,
  AllowedEntryRemovedResponse,
  AllowedListsView,
  AllowedPersonView,
  DailyCapSavedResponse,
  DraftDebounceSavedResponse,
  InstanceConfigView,
  SpendView,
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
  dailyCapSavedSchema,
  draftDebounceSavedSchema,
  instanceConfigSchema,
  spendViewSchema,
} from "./schemas";
import type { InstanceConfigReadout } from "./types";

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

    const read = { revision: "12", keys: [passphrase] };

    const parsed = parseWithSchema(instanceConfigSchema, read);

    expect(parsed).toEqual({ ok: true, value: read });
  });

  it("keeps an unknown key rather than failing the list", () => {
    const parsed = parseWithSchema(instanceConfigSchema, {
      revision: "12",
      keys: [{ key: "host-weather", livesIn: "default" }],
    });

    expect(parsed).toEqual({
      ok: true,
      value: {
        revision: "12",
        keys: [{ key: "unknown", livesIn: "default" }],
      },
    });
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

const PINS = {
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
} as const;

void PINS;
