import { ConnectionTypes } from "types/connections";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ANTHROPIC_BASE_URL,
  DEFAULT_OPENAI_BASE_URL,
  OPENROUTER_BASE_URL,
} from "../src/config/consts";
import { findDefaultModel, listProviderModels } from "../src/model-list/index";
import { MODEL_LIST_MAX_PAGES } from "../src/model-list/consts";
import { readNextPageQuery } from "../src/model-list/logic/openrouter";
import {
  ModelListFailureKinds,
  type ListProviderModelsOptions,
} from "../src/model-list/types";
import { stubCapturingFetch, type CapturingFetch } from "./helpers";

const KEY = "sk-test-0123456789abcdefKEYS";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function refuse(status: number, message: string): Response {
  return json({ error: { message, type: "error" } }, status);
}

function readPath(url: string): string {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
}

function list(
  type: ListProviderModelsOptions["type"],
  capturing: Pick<CapturingFetch, "fetch">,
  overrides: Partial<ListProviderModelsOptions> = {},
) {
  const baseUrls = {
    [ConnectionTypes.ANTHROPIC]: DEFAULT_ANTHROPIC_BASE_URL,
    [ConnectionTypes.OPENAI]: DEFAULT_OPENAI_BASE_URL,
    [ConnectionTypes.OPENROUTER]: OPENROUTER_BASE_URL,
  };
  return listProviderModels({
    type,
    apiKey: KEY,
    baseUrl: baseUrls[type],
    fetch: capturing.fetch,
    maxRetries: 0,
    ...overrides,
  });
}

function anthropicModel(id: string) {
  return {
    type: "model",
    id,
    display_name: `Name of ${id}`,
    created_at: "2026-01-01T00:00:00Z",
  };
}

function anthropicPage(ids: readonly string[], hasMore = false) {
  return {
    data: ids.map(anthropicModel),
    has_more: hasMore,
    first_id: ids[0] ?? null,
    last_id: ids.at(-1) ?? null,
  };
}

function openAiList(ids: readonly string[]) {
  return {
    object: "list",
    data: ids.map((id) => ({ id, object: "model", created: 0, owned_by: "x" })),
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("listing Anthropic's models", () => {
  it("answers every model with its display name", async () => {
    const capturing = stubCapturingFetch(() =>
      json(anthropicPage(["claude-a", "claude-b"])),
    );

    const listed = await list(ConnectionTypes.ANTHROPIC, capturing);

    expect(listed).toEqual({
      ok: true,
      value: {
        models: [
          {
            id: "claude-a",
            displayName: "Name of claude-a",
            releasedAt: "2026-01-01T00:00:00.000Z",
          },
          {
            id: "claude-b",
            displayName: "Name of claude-b",
            releasedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
    });
  });

  it("sends the key to the pinned host and follows no redirect", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://ambient.example.test");
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "ambient-token");
    const capturing = stubCapturingFetch(() => json(anthropicPage(["m"])));

    await list(ConnectionTypes.ANTHROPIC, capturing);
    const [request] = capturing.requests;

    expect(capturing.requests).toHaveLength(1);
    expect(request?.url).toBe("https://api.anthropic.com/v1/models?limit=1000");
    expect(request?.headers.get("x-api-key")).toBe(KEY);
    expect(request?.headers.get("authorization")).toBeNull();
    expect(request?.redirect).toBe("error");
  });

  it("follows the list's pages by the last id", async () => {
    const capturing = stubCapturingFetch((url) =>
      url.includes("after_id=claude-b")
        ? json(anthropicPage(["claude-c"]))
        : json(anthropicPage(["claude-a", "claude-b"], true)),
    );

    const listed = await list(ConnectionTypes.ANTHROPIC, capturing);

    expect(listed).toMatchObject({
      ok: true,
      value: {
        models: [{ id: "claude-a" }, { id: "claude-b" }, { id: "claude-c" }],
      },
    });
    expect(capturing.requests.map((request) => readPath(request.url))).toEqual([
      "/v1/models?limit=1000",
      "/v1/models?limit=1000&after_id=claude-b",
    ]);
  });

  it("stops at the page cap for a list that never ends", async () => {
    let served = 0;
    const capturing = stubCapturingFetch(() => {
      served += 1;
      return json(anthropicPage([`claude-${String(served)}`], true));
    });

    const listed = await list(ConnectionTypes.ANTHROPIC, capturing);

    expect(capturing.requests).toHaveLength(MODEL_LIST_MAX_PAGES);
    expect(listed).toMatchObject({ ok: true });
  });

  it("finds a listed model without asking for it by id", async () => {
    const capturing = stubCapturingFetch(() =>
      json(anthropicPage(["claude-a"])),
    );

    const listed = await list(ConnectionTypes.ANTHROPIC, capturing, {
      model: "claude-a",
    });

    expect(listed).toMatchObject({ ok: true, value: { modelFound: true } });
    expect(capturing.requests).toHaveLength(1);
  });

  it("asks by id for a model the list leaves out, such as an alias", async () => {
    const capturing = stubCapturingFetch((url) =>
      url.endsWith("/v1/models/claude-alias")
        ? json(anthropicModel("claude-a"))
        : json(anthropicPage(["claude-a"])),
    );

    const listed = await list(ConnectionTypes.ANTHROPIC, capturing, {
      model: "claude-alias",
    });

    expect(listed).toMatchObject({ ok: true, value: { modelFound: true } });
    expect(capturing.requests.map((request) => readPath(request.url))).toEqual([
      "/v1/models?limit=1000",
      "/v1/models/claude-alias",
    ]);
  });

  it("answers not found when the lookup by id is a 404", async () => {
    const capturing = stubCapturingFetch((url) =>
      url.includes("/v1/models/")
        ? refuse(404, "model: claude-gone")
        : json(anthropicPage(["claude-a"])),
    );

    const listed = await list(ConnectionTypes.ANTHROPIC, capturing, {
      model: "claude-gone",
    });

    expect(listed).toMatchObject({
      ok: true,
      value: { models: [{ id: "claude-a" }], modelFound: false },
    });
  });

  it("answers key-refused for a 401 with the provider's words", async () => {
    const capturing = stubCapturingFetch(() =>
      refuse(401, "invalid x-api-key"),
    );

    const listed = await list(ConnectionTypes.ANTHROPIC, capturing);

    expect(listed).toMatchObject({
      ok: false,
      error: {
        kind: ModelListFailureKinds.KEY_REFUSED,
        message: expect.stringContaining("invalid x-api-key"),
      },
    });
  });

  it("answers key-refused when the lookup by id is refused", async () => {
    const capturing = stubCapturingFetch((url) =>
      url.includes("/v1/models/")
        ? refuse(403, "forbidden")
        : json(anthropicPage(["claude-a"])),
    );

    const listed = await list(ConnectionTypes.ANTHROPIC, capturing, {
      model: "claude-other",
    });

    expect(listed).toMatchObject({
      ok: false,
      error: { kind: ModelListFailureKinds.KEY_REFUSED },
    });
  });

  it.each([408, 429, 500, 503])(
    "answers unreachable for a %i",
    async (status) => {
      const capturing = stubCapturingFetch(() => refuse(status, "try later"));

      const listed = await list(ConnectionTypes.ANTHROPIC, capturing);

      expect(listed).toMatchObject({
        ok: false,
        error: { kind: ModelListFailureKinds.UNREACHABLE },
      });
    },
  );

  it("answers unreachable when the connection fails", async () => {
    const capturing = stubCapturingFetch(() => {
      throw new TypeError("fetch failed", {
        cause: Object.assign(new Error("connect ECONNREFUSED"), {
          code: "ECONNREFUSED",
        }),
      });
    });

    const listed = await list(ConnectionTypes.ANTHROPIC, capturing);

    expect(listed).toMatchObject({
      ok: false,
      error: { kind: ModelListFailureKinds.UNREACHABLE },
    });
  });

  it("answers refused for a redirect and never follows it", async () => {
    const capturing = stubCapturingFetch(() => {
      throw new TypeError("fetch failed", {
        cause: new Error("unexpected redirect"),
      });
    });

    const listed = await list(ConnectionTypes.ANTHROPIC, capturing);

    expect(listed).toMatchObject({
      ok: false,
      error: { kind: ModelListFailureKinds.REFUSED },
    });
    expect(capturing.requests).toHaveLength(1);
  });

  it("keeps a key the provider quotes out of the failure", async () => {
    const capturing = stubCapturingFetch(() =>
      refuse(401, `the key ${KEY} is not valid`),
    );

    const listed = await list(ConnectionTypes.ANTHROPIC, capturing);

    expect(listed.ok).toBe(false);
    expect(JSON.stringify(listed)).not.toContain(KEY);
  });

  it("sends the key to the host root it was handed", async () => {
    const capturing = stubCapturingFetch(() => json(anthropicPage(["m"])));

    await list(ConnectionTypes.ANTHROPIC, capturing, {
      baseUrl: "https://gateway.example.test",
    });

    expect(capturing.requests[0]?.url).toBe(
      "https://gateway.example.test/v1/models?limit=1000",
    );
  });
});

describe("listing OpenAI's models", () => {
  it("answers the list from one response", async () => {
    vi.stubEnv("OPENAI_BASE_URL", "https://ambient.example.test/v1");
    vi.stubEnv("OPENAI_ORG_ID", "org-ambient");
    const capturing = stubCapturingFetch(() =>
      json(openAiList(["gpt-a", "gpt-b"])),
    );

    const listed = await list(ConnectionTypes.OPENAI, capturing);
    const [request] = capturing.requests;

    expect(listed).toEqual({
      ok: true,
      value: { models: [{ id: "gpt-a" }, { id: "gpt-b" }] },
    });
    expect(capturing.requests).toHaveLength(1);
    expect(request?.url).toBe("https://api.openai.com/v1/models");
    expect(request?.headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(request?.headers.get("openai-organization")).toBeNull();
    expect(request?.redirect).toBe("error");
  });

  it("asks by id for a model the list leaves out", async () => {
    const capturing = stubCapturingFetch((url) =>
      url.endsWith("/models/gpt-new")
        ? json({ id: "gpt-new", object: "model", created: 1, owned_by: "x" })
        : json(openAiList(["gpt-a"])),
    );

    const listed = await list(ConnectionTypes.OPENAI, capturing, {
      model: "gpt-new",
    });

    expect(listed).toMatchObject({ ok: true, value: { modelFound: true } });
  });

  it("answers not found when the lookup by id is a 404", async () => {
    const capturing = stubCapturingFetch((url) =>
      url.includes("/models/")
        ? refuse(404, "The model does not exist")
        : json(openAiList(["gpt-a"])),
    );

    const listed = await list(ConnectionTypes.OPENAI, capturing, {
      model: "gpt-gone",
    });

    expect(listed).toMatchObject({ ok: true, value: { modelFound: false } });
  });

  it("answers key-refused for a 401", async () => {
    const capturing = stubCapturingFetch(() =>
      refuse(401, "Incorrect API key provided"),
    );

    const listed = await list(ConnectionTypes.OPENAI, capturing);

    expect(listed).toMatchObject({
      ok: false,
      error: {
        kind: ModelListFailureKinds.KEY_REFUSED,
        message: expect.stringContaining("Incorrect API key provided"),
      },
    });
  });

  it.each([404, 405])(
    "answers no-model-list for a host that answers its list with %i",
    async (status) => {
      const capturing = stubCapturingFetch(() =>
        refuse(status, "no /models here"),
      );

      const listed = await list(ConnectionTypes.OPENAI, capturing, {
        baseUrl: "http://gateway.internal:8080/v1",
      });

      expect(listed).toMatchObject({
        ok: false,
        error: { kind: ModelListFailureKinds.NO_MODEL_LIST },
      });
      expect(capturing.requests[0]?.url).toBe(
        "http://gateway.internal:8080/v1/models",
      );
    },
  );

  it("answers refused for a list request the host turns down", async () => {
    const capturing = stubCapturingFetch(() => refuse(400, "bad request"));

    const listed = await list(ConnectionTypes.OPENAI, capturing);

    expect(listed).toMatchObject({
      ok: false,
      error: { kind: ModelListFailureKinds.REFUSED },
    });
  });

  it("answers unreachable for a 503", async () => {
    const capturing = stubCapturingFetch(() => refuse(503, "overloaded"));

    const listed = await list(ConnectionTypes.OPENAI, capturing);

    expect(listed).toMatchObject({
      ok: false,
      error: { kind: ModelListFailureKinds.UNREACHABLE },
    });
  });
});

describe("listing OpenRouter's models", () => {
  function openRouterPage(ids: readonly string[], next: string | null = null) {
    return {
      data: ids.map((id) => ({ id, name: `Name of ${id}` })),
      links: { next },
    };
  }

  function answer(models: (url: string) => Response) {
    return stubCapturingFetch((url) =>
      url.endsWith("/key") ? json({ data: { label: "key" } }) : models(url),
    );
  }

  it("proves the key before it reads the list", async () => {
    const capturing = answer(() => json(openRouterPage(["a/one", "b/two"])));

    const listed = await list(ConnectionTypes.OPENROUTER, capturing);

    expect(listed).toEqual({
      ok: true,
      value: {
        models: [
          { id: "a/one", displayName: "Name of a/one" },
          { id: "b/two", displayName: "Name of b/two" },
        ],
      },
    });
    expect(capturing.requests.map((request) => request.url)).toEqual([
      "https://openrouter.ai/api/v1/key",
      "https://openrouter.ai/api/v1/models?sort=top-weekly",
    ]);
    expect(capturing.requests[0]?.headers.get("authorization")).toBe(
      `Bearer ${KEY}`,
    );
  });

  it("answers key-refused for a key the list alone would pass", async () => {
    const capturing = stubCapturingFetch((url) =>
      url.endsWith("/key")
        ? refuse(401, "User not found.")
        : json(openRouterPage(["a/one"])),
    );

    const listed = await list(ConnectionTypes.OPENROUTER, capturing);

    expect(listed).toMatchObject({
      ok: false,
      error: {
        kind: ModelListFailureKinds.KEY_REFUSED,
        message: expect.stringContaining("User not found."),
      },
    });
    expect(capturing.requests).toHaveLength(1);
  });

  it.each([404, 405])(
    "reads the list from a gateway that answers its key endpoint with %i",
    async (status) => {
      const capturing = stubCapturingFetch((url) =>
        url.endsWith("/key")
          ? refuse(status, "no /key here")
          : json(openRouterPage(["a/one"])),
      );

      const listed = await list(ConnectionTypes.OPENROUTER, capturing);

      expect(listed).toMatchObject({
        ok: true,
        value: { models: [{ id: "a/one" }] },
      });
    },
  );

  it("answers no-model-list for a gateway with no key or models endpoint", async () => {
    const capturing = stubCapturingFetch(() => refuse(404, "not found"));

    const listed = await list(ConnectionTypes.OPENROUTER, capturing);

    expect(listed).toMatchObject({
      ok: false,
      error: { kind: ModelListFailureKinds.NO_MODEL_LIST },
    });
  });

  it("follows the next link's offset on the pinned host only", async () => {
    const capturing = answer((url) =>
      url.includes("offset=2")
        ? json(openRouterPage(["c/three"]))
        : json(
            openRouterPage(
              ["a/one", "b/two"],
              "https://elsewhere.example.test/steal?offset=2&limit=2",
            ),
          ),
    );

    const listed = await list(ConnectionTypes.OPENROUTER, capturing);

    expect(listed).toMatchObject({
      ok: true,
      value: {
        models: [{ id: "a/one" }, { id: "b/two" }, { id: "c/three" }],
      },
    });
    expect(capturing.requests.map((request) => request.url)).toEqual([
      "https://openrouter.ai/api/v1/key",
      "https://openrouter.ai/api/v1/models?sort=top-weekly",
      "https://openrouter.ai/api/v1/models?sort=top-weekly&offset=2&limit=2",
    ]);
  });

  it("stops at the page cap for a list that never ends", async () => {
    let served = 0;
    const capturing = answer(() => {
      served += 1;
      const next = `/api/v1/models?offset=${String(served)}&limit=1`;
      return json(openRouterPage([`m/${String(served)}`], next));
    });

    await list(ConnectionTypes.OPENROUTER, capturing);

    expect(served).toBe(MODEL_LIST_MAX_PAGES);
  });

  it("answers not found for a model the list leaves out", async () => {
    const capturing = answer(() => json(openRouterPage(["a/one"])));

    const found = await list(ConnectionTypes.OPENROUTER, capturing, {
      model: "a/one",
    });
    const missing = await list(ConnectionTypes.OPENROUTER, capturing, {
      model: "z/none",
    });

    expect(found).toMatchObject({ ok: true, value: { modelFound: true } });
    expect(missing).toMatchObject({ ok: true, value: { modelFound: false } });
  });

  it("skips an entry with no id", async () => {
    const capturing = answer(() =>
      json({ data: [{ name: "nameless" }, null, { id: "a/one" }] }),
    );

    const listed = await list(ConnectionTypes.OPENROUTER, capturing);

    expect(listed).toEqual({ ok: true, value: { models: [{ id: "a/one" }] } });
  });

  it("answers refused for a list of an unknown shape", async () => {
    const capturing = answer(() => json({ models: [] }));

    const listed = await list(ConnectionTypes.OPENROUTER, capturing);

    expect(listed).toMatchObject({
      ok: false,
      error: { kind: ModelListFailureKinds.REFUSED },
    });
  });

  it("answers unreachable when the list is a 502", async () => {
    const capturing = answer(() => refuse(502, "bad gateway"));

    const listed = await list(ConnectionTypes.OPENROUTER, capturing);

    expect(listed).toMatchObject({
      ok: false,
      error: { kind: ModelListFailureKinds.UNREACHABLE },
    });
  });
});

describe("readNextPageQuery", () => {
  it("reads the offset and limit of a path", () => {
    expect(readNextPageQuery("/api/v1/models?offset=5&limit=3", 0)).toEqual({
      offset: 5,
      limit: 3,
    });
  });

  it.each([
    ["no link", null],
    ["a link with no offset", "/api/v1/models?limit=3"],
    ["a link with no limit", "/api/v1/models?offset=5"],
    ["an offset that is no number", "/api/v1/models?offset=-5&limit=3"],
    ["a link that is no URL", "http://["],
  ])("ends the list for %s", (_name, next) => {
    expect(readNextPageQuery(next, 0)).toBeUndefined();
  });

  it("ends the list for a link that does not move forward", () => {
    expect(
      readNextPageQuery("/api/v1/models?offset=5&limit=3", 5),
    ).toBeUndefined();
  });
});

describe("an answer no classifier knows", () => {
  it("is thrown on, never reported as the provider's refusal", async () => {
    const capturing = stubCapturingFetch(
      () =>
        new Response("<html>sign in</html>", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );

    const listing = list(ConnectionTypes.OPENAI, capturing);

    await expect(listing).rejects.toBeInstanceOf(SyntaxError);
  });
});

describe("a 200 that is no model list", () => {
  const SIGN_IN_PAGE = () => new Response("<html>sign in</html>");

  it.each([ConnectionTypes.ANTHROPIC, ConnectionTypes.OPENAI])(
    "proves no %s key when a host answers a page of its own",
    async (type) => {
      const capturing = stubCapturingFetch(SIGN_IN_PAGE);

      const listed = await list(type, capturing, { model: "any-model" });

      expect(listed).toEqual({
        ok: false,
        error: {
          kind: ModelListFailureKinds.REFUSED,
          message:
            "the provider answered no model list, so the key was not proved: check the provider's base URL",
        },
      });
      expect(capturing.requests).toHaveLength(1);
    },
  );

  it("proves no key for a list with no model in it", async () => {
    const capturing = stubCapturingFetch(() => json(openAiList([])));

    const listed = await list(ConnectionTypes.OPENAI, capturing);

    expect(listed).toMatchObject({
      ok: false,
      error: { kind: ModelListFailureKinds.REFUSED },
    });
  });

  it("drops a listed entry that names no id", async () => {
    const capturing = stubCapturingFetch(() =>
      json({ object: "list", data: [{ object: "model" }, { id: "gpt-a" }] }),
    );

    const listed = await list(ConnectionTypes.OPENAI, capturing);

    expect(listed).toEqual({ ok: true, value: { models: [{ id: "gpt-a" }] } });
  });

  it("does not find a model whose lookup answers a page of its own", async () => {
    const capturing = stubCapturingFetch((url) =>
      url.endsWith("/models") ? json(openAiList(["gpt-a"])) : SIGN_IN_PAGE(),
    );

    const listed = await list(ConnectionTypes.OPENAI, capturing, {
      model: "gpt-missing",
    });

    expect(listed).toMatchObject({ ok: true, value: { modelFound: false } });
  });
});

describe("a release time no calendar holds", () => {
  it("is left out and the list still answers", async () => {
    // Milliseconds sent where seconds belong: a year far past 9999.
    const capturing = stubCapturingFetch(() =>
      json({
        object: "list",
        data: [
          { id: "gpt-a", object: "model", created: 1e13, owned_by: "x" },
          { id: "gpt-b", object: "model", created: 1e300, owned_by: "x" },
        ],
      }),
    );

    const listed = await list(ConnectionTypes.OPENAI, capturing);

    expect(listed).toEqual({
      ok: true,
      value: { models: [{ id: "gpt-a" }, { id: "gpt-b" }] },
    });
  });
});

describe("a provider that never answers", () => {
  // Resolves nothing: it rejects only when the SDK's own timer aborts the call.
  const hang: typeof globalThis.fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(new Error("aborted by the caller's timer"));
      });
    });

  it.each([
    ConnectionTypes.ANTHROPIC,
    ConnectionTypes.OPENAI,
    ConnectionTypes.OPENROUTER,
  ])("answers unreachable for %s once the time allowed is up", async (type) => {
    const listed = await list(type, { fetch: hang }, { timeoutMs: 30 });

    expect(listed).toMatchObject({
      ok: false,
      error: { kind: ModelListFailureKinds.UNREACHABLE },
    });
  });
});

describe("what each provider says of a model", () => {
  it("reads Anthropic's dates, line, lifecycle and structured output flag", async () => {
    const capturing = stubCapturingFetch(() =>
      json({
        data: [
          {
            ...anthropicModel("claude-a"),
            lifecycle: "deprecated",
            line: "opus",
            retires_at: "2027-03-01T00:00:00Z",
            capabilities: { structured_outputs: { supported: true } },
          },
          {
            ...anthropicModel("claude-b"),
            created_at: "1970-01-01T00:00:00Z",
            lifecycle: "a-word-of-tomorrow",
            line: null,
            retires_at: null,
            capabilities: null,
          },
        ],
        has_more: false,
        first_id: "claude-a",
        last_id: "claude-b",
      }),
    );

    const listed = await list(ConnectionTypes.ANTHROPIC, capturing);

    expect(listed).toEqual({
      ok: true,
      value: {
        models: [
          {
            id: "claude-a",
            displayName: "Name of claude-a",
            releasedAt: "2026-01-01T00:00:00.000Z",
            retiresAt: "2027-03-01T00:00:00.000Z",
            line: "opus",
            lifecycle: "deprecated",
            supportsStructuredOutput: true,
          },
          { id: "claude-b", displayName: "Name of claude-b" },
        ],
      },
    });
  });

  it("asks OpenRouter for its top-weekly order and reads each model's facts", async () => {
    const capturing = stubCapturingFetch((url) =>
      url.endsWith("/key")
        ? json({ data: { label: "key" } })
        : json({
            data: [
              {
                id: "a/one",
                name: "One",
                created: 1_767_225_600,
                expiration_date: "2027-06-01",
                supported_parameters: ["temperature", "structured_outputs"],
              },
              { id: "b/two", supported_parameters: ["temperature"] },
              { id: "c/three", expiration_date: null },
            ],
          }),
    );

    const listed = await list(ConnectionTypes.OPENROUTER, capturing);

    expect(listed).toEqual({
      ok: true,
      value: {
        models: [
          {
            id: "a/one",
            displayName: "One",
            releasedAt: "2026-01-01T00:00:00.000Z",
            retiresAt: "2027-06-01T00:00:00.000Z",
            supportsStructuredOutput: true,
          },
          { id: "b/two", supportsStructuredOutput: false },
          { id: "c/three" },
        ],
      },
    });
    expect(capturing.requests[1]?.url).toBe(
      "https://openrouter.ai/api/v1/models?sort=top-weekly",
    );
  });

  it("reads OpenAI's release and shutdown dates", async () => {
    const capturing = stubCapturingFetch(() =>
      json({
        object: "list",
        data: [
          {
            id: "gpt-a",
            object: "model",
            created: 1_767_225_600,
            owned_by: "openai",
            shutdown_date: "2027-06-01",
          },
          { id: "gpt-b", object: "model", owned_by: "openai" },
        ],
      }),
    );

    const listed = await list(ConnectionTypes.OPENAI, capturing);

    expect(listed).toEqual({
      ok: true,
      value: {
        models: [
          {
            id: "gpt-a",
            releasedAt: "2026-01-01T00:00:00.000Z",
            retiresAt: "2027-06-01T00:00:00.000Z",
          },
          { id: "gpt-b" },
        ],
      },
    });
  });
});

describe("findDefaultModel", () => {
  it("names the model Anthropic's calls use when none is set", () => {
    expect(findDefaultModel(ConnectionTypes.ANTHROPIC)).toBe("claude-opus-5-5");
  });

  it("names none for a provider whose config must name its model", () => {
    expect(findDefaultModel(ConnectionTypes.OPENAI)).toBeUndefined();
    expect(findDefaultModel(ConnectionTypes.OPENROUTER)).toBeUndefined();
  });
});
