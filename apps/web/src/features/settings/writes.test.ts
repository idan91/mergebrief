// @vitest-environment jsdom
// Wire-level tests: each save's method, address and body, and that its
// answer runs the parser.
import { QueryClient } from "@tanstack/react-query";
import { encodeSettingsPassphrase, SETTINGS_PASSPHRASE_HEADER } from "contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../../data/apiFetch";
import {
  buildAccountCandidatesQueryOptions,
  buildAllowedListsQueryOptions,
  buildConnectionsQueryOptions,
  findAllowedPerson,
  listProviderModels,
} from "./queries";
import {
  addAllowedAccount,
  addAllowedPerson,
  removeAllowedAccount,
  removeAllowedPerson,
  removeConnection,
  saveConnection,
  refreshProviderModels,
  setDailyCap,
  setDetailConcurrency,
  setDraftDebounce,
  setForceMultiCall,
  setFullRegeneration,
  setGenerator,
  setHardTimeout,
  setHugeSpanRatio,
  setInactivityTimeout,
  setKillGrace,
  setRevisionNarrative,
  setTriggerConditions,
} from "./writes";

const fetchMock = vi.fn<typeof fetch>();

const ADDED = { revision: "8", entry: { id: "5", githubId: "4100" } };

function answerAdded(): void {
  fetchMock.mockImplementation(() =>
    Promise.resolve(Response.json(ADDED, { status: 201 })),
  );
}

function readHeaders(init: RequestInit): Record<string, string> {
  const headers = init.headers;
  if (headers === undefined) {
    return {};
  }
  return Object.fromEntries(new Headers(headers));
}

function readCall(index = 0): { url: string; init: RequestInit } {
  const call = fetchMock.mock.calls[index];
  if (call === undefined) {
    throw new Error("no request was sent");
  }
  const [input, init] = call;
  const url = input instanceof Request ? input.url : input.toString();
  return { url, init: init ?? {} };
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("the allowed-list reads", () => {
  it("reads both lists through the parser", async () => {
    const lists = { revision: "7", users: [], accounts: [] };
    fetchMock.mockResolvedValue(Response.json(lists));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const view = await client.fetchQuery(buildAllowedListsQueryOptions());

    expect(view).toEqual(lists);
    expect(readCall().url).toBe("/api/instance-settings/allowed");
  });

  it("looks a person up by the exact login", async () => {
    const person = { githubId: "4100", login: "cara", avatarUrl: "https://a" };
    fetchMock.mockResolvedValue(Response.json(person));

    const found = await findAllowedPerson("cara");

    expect(found).toEqual(person);
    expect(readCall().url).toBe(
      "/api/instance-settings/allowed/users/lookup?login=cara",
    );
  });

  it("reads the accounts the App is installed on through the parser", async () => {
    const candidates = {
      accounts: [
        { githubId: "9000", login: "acme", avatarUrl: "https://a/9000" },
        { githubId: "9100", login: "octo-org" },
      ],
    };
    fetchMock.mockResolvedValue(Response.json(candidates));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const view = await client.fetchQuery(buildAccountCandidatesQueryOptions());

    expect(view).toEqual(candidates);
    expect(readCall().url).toBe(
      "/api/instance-settings/allowed/accounts/candidates",
    );
  });

  it("keys the candidates apart from the lists a refused save re-reads", () => {
    const lists = buildAllowedListsQueryOptions().queryKey;
    const candidates = buildAccountCandidatesQueryOptions().queryKey;

    expect(candidates.slice(0, lists.length)).not.toEqual(lists);
  });

  it("throws malformed for a lookup answer that names nobody", async () => {
    fetchMock.mockResolvedValue(Response.json({ login: "cara" }));

    await expect(findAllowedPerson("cara")).rejects.toMatchObject({
      code: "malformed",
    });
  });
});

describe("the allowed-list saves", () => {
  it("adds a person with the confirmed id and the reading's revision", async () => {
    const added = { revision: "8", entry: { id: "5", githubId: "4100" } };
    fetchMock.mockResolvedValue(Response.json(added, { status: 201 }));
    const body = { login: "cara", githubId: "4100", readRevision: "7" };

    const answer = await addAllowedPerson(body);

    expect(answer).toEqual(added);
    expect(readCall().url).toBe("/api/instance-settings/allowed/users");
    expect(readCall().init.method).toBe("POST");
    expect(readCall().init.body).toBe(JSON.stringify(body));
  });

  it("removes an entry by id, naming the reading's revision", async () => {
    fetchMock.mockResolvedValue(Response.json({ revision: "9" }));

    const answer = await removeAllowedPerson({
      entryId: "5",
      readRevision: "8",
    });

    expect(answer).toEqual({ revision: "9" });
    expect(readCall().url).toBe(
      "/api/instance-settings/allowed/users/5?readRevision=8",
    );
    expect(readCall().init.method).toBe("DELETE");
  });

  it("adds an account by id with the reading's revision", async () => {
    const added = {
      revision: "8",
      entry: { id: "6", githubId: "9000", login: "acme" },
    };
    fetchMock.mockResolvedValue(Response.json(added, { status: 201 }));
    const body = { githubId: "9000", readRevision: "7" };

    const answer = await addAllowedAccount(body);

    expect(answer).toEqual(added);
    expect(readCall().url).toBe("/api/instance-settings/allowed/accounts");
    expect(readCall().init.method).toBe("POST");
    expect(readCall().init.body).toBe(JSON.stringify(body));
  });

  it("removes an account entry by id, naming the reading's revision", async () => {
    fetchMock.mockResolvedValue(Response.json({ revision: "9" }));

    const answer = await removeAllowedAccount({
      entryId: "6",
      readRevision: "8",
    });

    expect(answer).toEqual({ revision: "9" });
    expect(readCall().url).toBe(
      "/api/instance-settings/allowed/accounts/6?readRevision=8",
    );
    expect(readCall().init.method).toBe("DELETE");
  });

  it.each([
    [
      "a person",
      (passphrase: string) =>
        addAllowedPerson(
          { login: "cara", githubId: "4100", readRevision: "7" },
          passphrase,
        ),
    ],
    [
      "an account",
      (passphrase: string) =>
        addAllowedAccount({ githubId: "9000", readRevision: "7" }, passphrase),
    ],
  ])("adds %s with the passphrase in its header", async (_kind, add) => {
    answerAdded();

    await add("correct horse");

    const { url, init } = readCall();
    expect(readHeaders(init)).toMatchObject({
      [SETTINGS_PASSPHRASE_HEADER]: encodeSettingsPassphrase("correct horse"),
    });
    expect(url).not.toContain("correct");
    expect(init.body).not.toContain("correct");
  });

  it("sends no passphrase header without a passphrase", async () => {
    answerAdded();

    await addAllowedPerson({
      login: "cara",
      githubId: "4100",
      readRevision: "7",
    });
    await removeAllowedPerson({ entryId: "5", readRevision: "8" });

    for (const index of [0, 1]) {
      const headers = readHeaders(readCall(index).init);
      expect(Object.keys(headers)).not.toContain(SETTINGS_PASSPHRASE_HEADER);
    }
  });

  it("throws the wire code of a refused save", async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        { error: "sign-in too old", code: "sign-in-too-old" },
        { status: 403 },
      ),
    );

    const refusal = removeAllowedPerson({ entryId: "5", readRevision: "8" });

    await expect(refusal).rejects.toBeInstanceOf(ApiError);
    await expect(refusal).rejects.toMatchObject({ code: "sign-in-too-old" });
  });
});

describe("the single-value saves", () => {
  it("saves the daily cap with the read's revision", async () => {
    const saved = { revision: "13", value: 40 };
    fetchMock.mockResolvedValue(Response.json(saved));
    const body = { value: 40, readRevision: "12" };

    const answer = await setDailyCap(body);

    expect(answer).toEqual(saved);
    expect(readCall().url).toBe("/api/instance-settings/daily-cap");
    expect(readCall().init.method).toBe("PUT");
    expect(readCall().init.body).toBe(JSON.stringify(body));
    expect(Object.keys(readHeaders(readCall().init))).not.toContain(
      SETTINGS_PASSPHRASE_HEADER,
    );
  });

  it("lifts the cap with the passphrase in its header, never the body", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ revision: "13", value: "unlimited" }),
    );

    await setDailyCap(
      { value: "unlimited", readRevision: "12" },
      "correct horse",
    );

    const { url, init } = readCall();
    expect(readHeaders(init)).toMatchObject({
      [SETTINGS_PASSPHRASE_HEADER]: encodeSettingsPassphrase("correct horse"),
    });
    expect(url).not.toContain("correct");
    expect(init.body).not.toContain("correct");
  });

  it("saves the draft wait, and no wait as null", async () => {
    fetchMock.mockResolvedValue(Response.json({ revision: "13", value: null }));
    const body = { value: null, readRevision: "12" };

    const answer = await setDraftDebounce(body);

    expect(answer).toEqual({ revision: "13", value: null });
    expect(readCall().url).toBe("/api/instance-settings/draft-debounce");
    expect(readCall().init.method).toBe("PUT");
    expect(readCall().init.body).toBe(JSON.stringify(body));
  });

  it("saves the trigger conditions block with no passphrase", async () => {
    const view = { revision: "13", value: "off", unreadable: false };
    fetchMock.mockResolvedValue(Response.json(view));
    const body = { value: "off", readRevision: "12" };

    const answer = await setTriggerConditions(body);

    expect(answer).toEqual(view);
    const { url, init } = readCall();
    expect(url).toBe("/api/instance-settings/trigger-conditions");
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(JSON.stringify(body));
    expect(readHeaders(init)).not.toHaveProperty(SETTINGS_PASSPHRASE_HEADER);
  });

  it("throws malformed for a saved cap the parser cannot read", async () => {
    fetchMock.mockResolvedValue(Response.json({ revision: "13" }));

    const save = setDailyCap({ value: 40, readRevision: "12" });

    await expect(save).rejects.toMatchObject({ code: "malformed" });
  });
});

describe("the generator form's wire", () => {
  it("saves the choice at the read's revision, passphrase in its header", async () => {
    const value = { provider: "openai", model: "gpt-5.2" } as const;
    fetchMock.mockResolvedValue(Response.json({ revision: "13", value }));
    const body = { value, readRevision: "12" };

    const answer = await setGenerator(body, "correct horse");

    expect(answer).toEqual({ revision: "13" });
    expect(readCall().url).toBe("/api/instance-settings/generator");
    expect(readCall().init.method).toBe("PUT");
    expect(readCall().init.body).toBe(JSON.stringify(body));
    expect(readHeaders(readCall().init)).toMatchObject({
      [SETTINGS_PASSPHRASE_HEADER]: encodeSettingsPassphrase("correct horse"),
    });
  });

  it("reads a page of a provider's models by text, offset and limit", async () => {
    const page = {
      refreshedAt: null,
      hasList: false,
      items: [],
      nextOffset: null,
    };
    fetchMock.mockResolvedValue(Response.json({ ...page, provider: "openai" }));

    const answer = await listProviderModels("openai", {
      text: "gpt 5",
      offset: 10,
      limit: 10,
    });

    expect(answer).toEqual(page);
    const url = new URL(readCall().url, "http://localhost");
    expect(url.pathname).toBe("/api/instance-settings/models/openai");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: "gpt 5",
      offset: "10",
      limit: "10",
    });
  });

  it("leaves blank text off the models address", async () => {
    const page = {
      refreshedAt: null,
      hasList: false,
      items: [],
      nextOffset: null,
    };
    fetchMock.mockResolvedValue(Response.json(page));

    await listProviderModels("anthropic", { text: "", offset: 0, limit: 10 });

    const url = new URL(readCall().url, "http://localhost");
    expect(url.searchParams.has("q")).toBe(false);
  });

  it("asks for a refresh of the provider's list and takes the empty 202", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 202 }));

    await refreshProviderModels("openrouter");

    expect(readCall().url).toBe(
      "/api/instance-settings/models/openrouter/refresh",
    );
    expect(readCall().init.method).toBe("POST");
  });

  it("throws the refresh refusal with its code", async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        { error: "too soon", code: "model-refresh-too-soon" },
        { status: 429 },
      ),
    );

    await expect(refreshProviderModels("anthropic")).rejects.toMatchObject({
      code: "model-refresh-too-soon",
    });
  });
});

const PENDING_ROW = {
  id: "c0a8f2d4",
  type: "anthropic",
  host: "api.anthropic.com",
  state: "pending",
  lastFour: "4f2a",
  setBy: "4012345",
  setAt: "2026-12-10T09:00:00.000Z",
};

describe("the Connection read and writes", () => {
  it("reads every saved secret's row through the parser", async () => {
    const view = { connections: [PENDING_ROW] };
    fetchMock.mockResolvedValue(Response.json(view));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const read = await client.fetchQuery(buildConnectionsQueryOptions());

    expect(read).toEqual(view);
    expect(readCall().url).toBe("/api/instance-settings/connections");
  });

  it("saves a key by type with the secret in the body alone", async () => {
    fetchMock.mockResolvedValue(Response.json(PENDING_ROW, { status: 202 }));

    const answer = await saveConnection(
      "anthropic",
      { secret: "sk-ant-0123456789abcdef" },
      "correct horse",
    );

    const { url, init } = readCall();
    expect(answer).toEqual(PENDING_ROW);
    expect(url).toBe("/api/instance-settings/connections/anthropic");
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(
      JSON.stringify({ secret: "sk-ant-0123456789abcdef" }),
    );
    expect(readHeaders(init)).toMatchObject({
      [SETTINGS_PASSPHRASE_HEADER]: encodeSettingsPassphrase("correct horse"),
    });
  });

  it("removes a type's key with the passphrase in its header", async () => {
    fetchMock.mockResolvedValue(Response.json({ connections: [] }));

    const answer = await removeConnection("openrouter", "correct horse");

    const { url, init } = readCall();
    expect(answer).toEqual({ connections: [] });
    expect(url).toBe("/api/instance-settings/connections/openrouter");
    expect(init.method).toBe("DELETE");
    expect(readHeaders(init)).toMatchObject({
      [SETTINGS_PASSPHRASE_HEADER]: encodeSettingsPassphrase("correct horse"),
    });
  });

  it("throws the wire code of a refused key", async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        { error: "bad", code: "connection-secret-invalid" },
        { status: 400 },
      ),
    );

    const save = saveConnection("openai", { secret: "short" });

    await expect(save).rejects.toBeInstanceOf(ApiError);
    await expect(save).rejects.toMatchObject({
      code: "connection-secret-invalid",
    });
  });
});

describe("the generator knobs' wire", () => {
  it.each([
    ["full-regeneration", setFullRegeneration, "on-model-swap"],
    ["detail-concurrency", setDetailConcurrency, 4],
    ["huge-span-ratio", setHugeSpanRatio, 0.5],
    ["revision-narrative", setRevisionNarrative, false],
    ["force-multi-call", setForceMultiCall, true],
    ["hard-timeout", setHardTimeout, 900_000],
    ["inactivity-timeout", setInactivityTimeout, 180_000],
    ["kill-grace", setKillGrace, 5000],
  ] as const)("saves %s at the read's revision", async (path, save, value) => {
    fetchMock.mockResolvedValue(Response.json({ revision: "13", value }));
    const body = { value, readRevision: "12" };

    const answer = await save(body as never);

    expect(answer).toEqual({ revision: "13" });
    expect(readCall().url).toBe(`/api/instance-settings/${path}`);
    expect(readCall().init.method).toBe("PUT");
    expect(readCall().init.body).toBe(JSON.stringify(body));
    expect(readHeaders(readCall().init)).not.toHaveProperty(
      SETTINGS_PASSPHRASE_HEADER,
    );
  });

  it("sends the default as null", async () => {
    fetchMock.mockResolvedValue(Response.json({ revision: "13", value: null }));
    const body = { value: null, readRevision: "12" };

    await setDetailConcurrency(body);

    expect(readCall().init.body).toBe(JSON.stringify(body));
  });
});
