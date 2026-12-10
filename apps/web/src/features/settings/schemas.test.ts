// Parser tests against realistic wire bodies: route tests that seed the query
// cache bypass the parser, so a shape drift would otherwise ship green.
import type {
  AllowedAccountCandidatesView,
  AllowedEntryAddedResponse,
  AllowedEntryRemovedResponse,
  AllowedListsView,
  AllowedPersonView,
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
  ],
};

describe("instanceConfigSchema", () => {
  it("reads every key with its value and where it lives", () => {
    const parsed = parseWithSchema(instanceConfigSchema, WIRE_INSTANCE_CONFIG);

    expect(parsed).toEqual({ ok: true, value: WIRE_INSTANCE_CONFIG });
  });

  it("reads an unknown location and value type, keeping the key", () => {
    const parsed = parseWithSchema(instanceConfigSchema, {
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

    const parsed = parseWithSchema(instanceConfigSchema, {
      keys: [passphrase],
    });

    expect(parsed).toEqual({ ok: true, value: { keys: [passphrase] } });
  });

  it("keeps an unknown key rather than failing the list", () => {
    const parsed = parseWithSchema(instanceConfigSchema, {
      keys: [{ key: "host-weather", livesIn: "default" }],
    });

    expect(parsed).toEqual({
      ok: true,
      value: { keys: [{ key: "unknown", livesIn: "default" }] },
    });
  });

  it("rejects a body without its keys", () => {
    expect(parseWithSchema(instanceConfigSchema, {}).ok).toBe(false);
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
} as const;

void PINS;
