// @vitest-environment jsdom
// Wire-level tests: each save's method, address and body, and that its
// answer runs the parser.
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../../data/apiFetch";
import { buildAllowedListsQueryOptions, findAllowedPerson } from "./queries";
import { addAllowedPerson, removeAllowedPerson } from "./writes";

const fetchMock = vi.fn<typeof fetch>();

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
    expect(JSON.parse(String(readCall().init.body))).toEqual(body);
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
