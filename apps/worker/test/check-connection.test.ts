// The `check-connection` task against a real migrated schema and the
// provider SDKs' own clients, their transport faked at fetch: a saved key is
// sent to its provider's models endpoint, and the answer decides whether it
// becomes the key in use.
import { randomBytes } from "node:crypto";
import type { GeneratorConfig } from "generators";
import { DEFAULT_LINK_FETCH } from "generators/link-fetch";
import type { JobHelpers } from "graphile-worker";
import {
  createConnectionStore,
  createEnvKeyProvider,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  createProviderModelStore,
  type ConnectionSummary,
  type KeyProvider,
  type ProviderModelListing,
  type ProviderModelStore,
} from "persistence";
import {
  seedConnection,
  seedProviderModels,
  type SeedConnectionInput,
} from "persistence/testing";
import {
  ConnectionStates,
  ConnectionTypes,
  type ProviderConnectionType,
} from "types/connections";
import { describe, expect, it } from "vitest";
import { UnopenableReasons } from "../src/connections";
import { UNOPENABLE_ERRORS } from "../src/connections/consts";
import { seedInstanceSettings } from "../src/first-boot";
import { createCheckConnectionTask } from "../src/task/check-connection";
import { UNREACHABLE_ERROR } from "../src/task/check-connection/consts";
import { collectOutputSecrets } from "../src/task/generate/logic/output-secret";
import {
  captureLogger,
  makeTrackerTransports,
  stubNoGitHubCheck,
} from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";

const shared = registerSharedPglite();

const KEY_REF = "SETTINGS_KEY_V1";
const KEYS = createEnvKeyProvider({
  [KEY_REF]: randomBytes(32).toString("base64"),
});
const LIVE_KEY = "sk-ant-api03-live-key-0123456789abcdef";
const SAVED_KEY = "sk-ant-api03-saved-key-aaaabbbbccccdddd";
const DEFAULT_MODEL = "claude-opus-5-5";
const ANTHROPIC_FILE: GeneratorConfig = { provider: "anthropic" };
const HOSTS = {
  [ConnectionTypes.ANTHROPIC]: "https://api.anthropic.com",
  [ConnectionTypes.OPENAI]: "https://api.openai.com",
  [ConnectionTypes.OPENROUTER]: "https://openrouter.ai",
  [ConnectionTypes.NOTION]: "https://api.notion.com",
  [ConnectionTypes.JIRA]: "https://acme.atlassian.net",
  [ConnectionTypes.GITHUB]: "https://api.github.com",
};
const FIRST_ATTEMPT = { attempts: 1, max_attempts: 5 };
const LAST_ATTEMPT = { attempts: 5, max_attempts: 5 };

function seed(
  overrides: Partial<SeedConnectionInput> = {},
): Promise<ConnectionSummary> {
  const type = overrides.type ?? ConnectionTypes.ANTHROPIC;
  return seedConnection(shared.handle, {
    type,
    state: ConnectionStates.PENDING,
    secret: SAVED_KEY,
    host: HOSTS[type],
    keyProvider: KEYS,
    keyRef: KEY_REF,
    ...overrides,
  });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function refuse(status: number, message: string): Response {
  return json({ type: "error", error: { type: "error", message } }, status);
}

function anthropicPage(ids: readonly string[]): Response {
  return json({
    data: ids.map((id) => ({
      type: "model",
      id,
      display_name: id,
      created_at: "2026-01-01T00:00:00Z",
    })),
    has_more: false,
    first_id: ids[0] ?? null,
    last_id: ids.at(-1) ?? null,
  });
}

function openAiList(ids: readonly string[]): Response {
  return json({
    object: "list",
    data: ids.map((id) => ({ id, object: "model", created: 1, owned_by: "x" })),
  });
}

interface SentRequest {
  readonly url: string;
  readonly headers: Headers;
}

interface Provider {
  readonly fetch: typeof globalThis.fetch;
  readonly requests: SentRequest[];
  /** What the provider answers; a test replaces it. */
  answer: (path: string) => Response;
}

function stubProvider(answer: Provider["answer"]): Provider {
  const provider: Provider = {
    requests: [],
    answer,
    fetch: (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      provider.requests.push({ url, headers: new Headers(init?.headers) });
      const parsed = new URL(url);
      return Promise.resolve(
        provider.answer(`${parsed.pathname}${parsed.search}`),
      );
    },
  };
  return provider;
}

interface CheckInputs {
  readonly file?: GeneratorConfig;
  readonly models?: Pick<ProviderModelStore, "replace" | "clear">;
  readonly keyProvider?: KeyProvider;
  readonly env?: Record<string, string>;
}

interface OpenedCheck {
  /** Runs the task for one row id, as graphile hands it a job. */
  readonly run: (
    id: string,
    attempts?: typeof FIRST_ATTEMPT,
  ) => Promise<unknown>;
  readonly readLogLines: () => Array<Record<string, unknown>>;
}

/** The real task over the real stores, after the first boot of `file`. */
async function openCheck(
  provider: Provider,
  inputs: CheckInputs = {},
): Promise<OpenedCheck> {
  const file = inputs.file ?? ANTHROPIC_FILE;
  const log = captureLogger();
  await seedInstanceSettings(
    shared.handle,
    {
      fileSettingValues: { maxGenerationsPerDay: null, debounceSeconds: null },
      generator: file,
      linkFetch: DEFAULT_LINK_FETCH,
    },
    log.logger,
  );
  const task = createCheckConnectionTask({
    store: createConnectionStore(shared.handle),
    models: inputs.models ?? createProviderModelStore(shared.handle),
    keyProvider: inputs.keyProvider ?? KEYS,
    fileGenerator: file,
    settings: createInstanceSettingsReader(
      createInstanceSettingsStore(shared.handle),
    ),
    trackers: makeTrackerTransports(),
    github: stubNoGitHubCheck(),
    envSecrets: collectOutputSecrets(inputs.env ?? {}),
    log: log.logger,
    fetch: provider.fetch,
    maxRetries: 0,
  });
  return {
    run: async (id, attempts = FIRST_ATTEMPT) =>
      task({ connection_id: id }, { job: attempts } as JobHelpers),
    readLogLines: log.readLines,
  };
}

function listConnections(): Promise<ConnectionSummary[]> {
  return createConnectionStore(shared.handle).list();
}

async function findConnection(id: string): Promise<ConnectionSummary> {
  const rows = await listConnections();
  const found = rows.find((row) => row.id === id);
  if (found === undefined) {
    throw new Error("the Connection is gone");
  }
  return found;
}

async function readSealedSecret(id: string): Promise<unknown> {
  const rows = await shared.raw(
    "select sealed_secret from connection where id = $1",
    [id],
  );
  return rows[0]?.["sealed_secret"];
}

function passes(): Provider {
  return stubProvider(() => anthropicPage([DEFAULT_MODEL, "claude-other"]));
}

describe("a saved key the provider accepts", () => {
  it("becomes the key in use", async () => {
    const saved = await seed();
    const check = await openCheck(passes());

    await check.run(saved.id);

    const row = await findConnection(saved.id);
    expect(row.state).toBe(ConnectionStates.ACTIVE);
    expect(row.lastCheckError).toBeUndefined();
    expect(row.lastCheckAt).toBeInstanceOf(Date);
    expect(check.readLogLines()).toContainEqual(
      expect.objectContaining({
        evt: "connection.check",
        outcome: "passed",
        connectionType: "anthropic",
        connectionId: saved.id,
      }),
    );
  });

  it("is sent to the provider's models endpoint and nowhere else", async () => {
    const saved = await seed();
    const provider = passes();
    const check = await openCheck(provider);

    await check.run(saved.id);

    expect(provider.requests.map((request) => request.url)).toEqual([
      "https://api.anthropic.com/v1/models?limit=1000",
    ]);
    expect(provider.requests[0]?.headers.get("x-api-key")).toBe(SAVED_KEY);
  });

  it("retires the key it replaces", async () => {
    const live = await seed({
      state: ConnectionStates.ACTIVE,
      secret: LIVE_KEY,
    });
    const saved = await seed();
    const check = await openCheck(passes());

    await check.run(saved.id);

    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.ACTIVE,
    );
    const replaced = await findConnection(live.id);
    expect(replaced.state).toBe(ConnectionStates.RETIRED);
    expect(replaced.retiredAt).toBeInstanceOf(Date);
    expect(await readSealedSecret(live.id)).toEqual(expect.any(String));
  });

  it("passes on a model the list lacks when the provider answers its id", async () => {
    const saved = await seed();
    const provider = stubProvider((path) =>
      path === `/v1/models/${DEFAULT_MODEL}`
        ? json({ type: "model", id: DEFAULT_MODEL, display_name: "Opus" })
        : anthropicPage(["claude-other"]),
    );
    const check = await openCheck(provider);

    await check.run(saved.id);

    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.ACTIVE,
    );
    expect(provider.requests.map((request) => request.url)).toEqual([
      "https://api.anthropic.com/v1/models?limit=1000",
      `https://api.anthropic.com/v1/models/${DEFAULT_MODEL}`,
    ]);
  });

  it("is checked against the model the instance stores", async () => {
    const { saved } = await seedLiveAndSaved();
    const provider = stubProvider((path) =>
      path === "/v1/models/claude-stored"
        ? refuse(404, "model: claude-stored")
        : anthropicPage([DEFAULT_MODEL]),
    );
    const check = await openCheck(provider, {
      file: { provider: "anthropic", model: "claude-stored" },
    });

    await check.run(saved.id);

    const row = await findConnection(saved.id);
    expect(row.state).toBe(ConnectionStates.REJECTED);
    expect(row.lastCheckError).toContain('"claude-stored"');
  });

  it("of another provider is proved by its list alone", async () => {
    const saved = await seed({
      type: ConnectionTypes.OPENAI,
      secret: "sk-proj-saved-openai-key-0000111122223333",
    });
    const provider = stubProvider((path) =>
      path === "/v1/models"
        ? openAiList(["gpt-any"])
        : refuse(404, "no such model"),
    );
    const check = await openCheck(provider, {
      file: { provider: "anthropic", model: "claude-stored" },
    });

    await check.run(saved.id);

    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.ACTIVE,
    );
    expect(provider.requests.map((request) => request.url)).toEqual([
      "https://api.openai.com/v1/models",
    ]);
  });
});

describe("a saved key the provider refuses", () => {
  it("is deleted, and the key in use keeps working", async () => {
    const live = await seed({
      state: ConnectionStates.ACTIVE,
      secret: LIVE_KEY,
    });
    const saved = await seed();
    const check = await openCheck(
      stubProvider(() => refuse(401, "invalid x-api-key")),
    );

    await check.run(saved.id);

    const row = await findConnection(saved.id);
    expect(row.state).toBe(ConnectionStates.REJECTED);
    expect(row.lastCheckError).toContain("invalid x-api-key");
    expect(await readSealedSecret(saved.id)).toBeNull();
    expect((await findConnection(live.id)).state).toBe(ConnectionStates.ACTIVE);
  });

  it("keeps the provider's words without the key or an env secret", async () => {
    const env = { GITHUB_WEBHOOK_SECRET: "whsec-env-secret-0123456789abcdef" };
    const saved = await seed();
    const check = await openCheck(
      stubProvider(() =>
        refuse(
          401,
          `key ${SAVED_KEY} is not valid for ${env.GITHUB_WEBHOOK_SECRET}`,
        ),
      ),
      { env },
    );

    await check.run(saved.id);

    const stored = (await findConnection(saved.id)).lastCheckError ?? "";
    const logged = JSON.stringify(check.readLogLines());
    expect(stored).toContain("is not valid for");
    for (const text of [stored, logged]) {
      expect(text).not.toContain(SAVED_KEY);
      expect(text).not.toContain(env.GITHUB_WEBHOOK_SECRET);
    }
  });

  it("is rejected for a model it cannot use while another key is in use", async () => {
    const { live, saved } = await seedLiveAndSaved();
    const check = await openCheck(
      stubProvider((path) =>
        path.startsWith("/v1/models/")
          ? refuse(404, "model not found")
          : anthropicPage(["claude-other"]),
      ),
    );

    await check.run(saved.id);

    const row = await findConnection(saved.id);
    expect(row.state).toBe(ConnectionStates.REJECTED);
    expect(row.lastCheckError).toBe(
      `the provider accepted the key, but the key cannot use the model "${DEFAULT_MODEL}"`,
    );
    expect((await findConnection(live.id)).state).toBe(ConnectionStates.ACTIVE);
  });

  it("logs the rejection by type and id", async () => {
    const saved = await seed();
    const check = await openCheck(
      stubProvider(() => refuse(403, "permission denied")),
    );

    await check.run(saved.id);

    expect(check.readLogLines()).toContainEqual(
      expect.objectContaining({
        level: "warn",
        evt: "connection.check",
        outcome: "rejected",
        connectionType: "anthropic",
        connectionId: saved.id,
        state: "rejected",
      }),
    );
  });
});

describe("a saved key for a provider with no key in use", () => {
  it("passes when it cannot use the model in effect, and its list is stored", async () => {
    const saved = await seed();
    const check = await openCheck(lacksModel("claude-gone"), {
      file: { provider: "anthropic", model: "claude-gone" },
    });

    await check.run(saved.id);

    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.ACTIVE,
    );
    const stored = await readStoredModels();
    expect(stored.models.map((model) => model.id)).toEqual([
      DEFAULT_MODEL,
      "claude-opus-older",
    ]);
    expect(check.readLogLines()).toContainEqual(
      expect.objectContaining({
        level: "warn",
        evt: "connection.check",
        outcome: "passed",
        connectionId: saved.id,
      }),
    );
  });

  it.each(Object.values(UnopenableReasons))(
    "passes beside a failing key that cannot be sent: %s",
    async (reason) => {
      await seed({
        state: ConnectionStates.FAILING,
        secret: LIVE_KEY,
        setAt: new Date("2026-12-01T00:00:00.000Z"),
        lastCheckError: UNOPENABLE_ERRORS[reason],
      });
      const saved = await seed();
      const check = await openCheck(lacksModel("claude-gone"), {
        file: { provider: "anthropic", model: "claude-gone" },
      });

      await check.run(saved.id);

      expect((await findConnection(saved.id)).state).toBe(
        ConnectionStates.ACTIVE,
      );
    },
  );

  it("is rejected beside a failing key its vendor refused", async () => {
    await seed({
      state: ConnectionStates.FAILING,
      secret: LIVE_KEY,
      setAt: new Date("2026-12-01T00:00:00.000Z"),
      lastCheckError: "invalid x-api-key",
    });
    const saved = await seed();
    const check = await openCheck(lacksModel("claude-gone"), {
      file: { provider: "anthropic", model: "claude-gone" },
    });

    await check.run(saved.id);

    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.REJECTED,
    );
  });
});

const GATEWAY_FILE: GeneratorConfig = {
  provider: "openai",
  model: "served-model",
  baseUrl: "http://gateway.internal:8080/v1",
};
const GATEWAY_HOST = "http://gateway.internal:8080";

/** A gateway's live key and a saved key behind it. */
async function seedGatewayKeys(): Promise<{
  readonly live: ConnectionSummary;
  readonly saved: ConnectionSummary;
}> {
  const gateway = { type: ConnectionTypes.OPENAI, host: GATEWAY_HOST };
  const live = await seed({
    ...gateway,
    state: ConnectionStates.ACTIVE,
    secret: LIVE_KEY,
  });
  const saved = await seed(gateway);
  return { live, saved };
}

describe("a saved key for a gateway the config file names", () => {
  it.each([404, 405])(
    "passes with a warning when the gateway answers its model list with %i",
    async (status) => {
      const { live, saved } = await seedGatewayKeys();
      const check = await openCheck(
        stubProvider(() => refuse(status, "no such route")),
        { file: GATEWAY_FILE },
      );

      await check.run(saved.id);

      expect((await findConnection(saved.id)).state).toBe(
        ConnectionStates.ACTIVE,
      );
      expect((await findConnection(live.id)).state).toBe(
        ConnectionStates.RETIRED,
      );
      expect(check.readLogLines()).toContainEqual(
        expect.objectContaining({
          level: "warn",
          outcome: "passed",
          connectionType: "openai",
          connectionId: saved.id,
        }),
      );
    },
  );

  it("clears the provider's stored list when a gateway serves none", async () => {
    await seedProviderModels(shared.handle, ConnectionTypes.OPENAI, [
      { id: "gpt-stored-earlier", rank: 0, isLead: true },
    ]);
    const { saved } = await seedGatewayKeys();
    const check = await openCheck(
      stubProvider(() => refuse(404, "no such route")),
      { file: GATEWAY_FILE },
    );

    await check.run(saved.id);

    expect(await readStoredModels(ConnectionTypes.OPENAI)).toEqual({
      refreshedAt: undefined,
      models: [],
    });
  });

  it("passes with a warning when the gateway leaves out the model it serves", async () => {
    const { saved } = await seedGatewayKeys();
    const check = await openCheck(
      stubProvider((path) =>
        path === "/v1/models"
          ? openAiList(["listed-model"])
          : refuse(404, "unknown model"),
      ),
      { file: GATEWAY_FILE },
    );

    await check.run(saved.id);

    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.ACTIVE,
    );
    expect(check.readLogLines()).toContainEqual(
      expect.objectContaining({ level: "warn", outcome: "passed" }),
    );
  });

  it.each([401, 403])(
    "is still rejected when the gateway refuses the key with %i",
    async (status) => {
      const { saved } = await seedGatewayKeys();
      const check = await openCheck(
        stubProvider(() => refuse(status, "denied")),
        { file: GATEWAY_FILE },
      );

      await check.run(saved.id);

      expect((await findConnection(saved.id)).state).toBe(
        ConnectionStates.REJECTED,
      );
    },
  );

  it("is rejected when the provider's own host answers no model list", async () => {
    const live = await seed({
      type: ConnectionTypes.OPENAI,
      state: ConnectionStates.ACTIVE,
      secret: LIVE_KEY,
    });
    const saved = await seed({ type: ConnectionTypes.OPENAI });
    const check = await openCheck(
      stubProvider(() => refuse(404, "no such route")),
      { file: { provider: "openai", model: "gpt-served" } },
    );

    await check.run(saved.id);

    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.REJECTED,
    );
    expect((await findConnection(live.id)).state).toBe(ConnectionStates.ACTIVE);
  });
});

describe("a provider that does not answer", () => {
  it("is tried again, then the key passes", async () => {
    const saved = await seed();
    const provider = stubProvider(() => refuse(503, "overloaded"));
    const check = await openCheck(provider);

    const first = check.run(saved.id);
    await expect(first).rejects.toThrow(
      "check-connection: the provider of the anthropic Connection could not be reached",
    );
    const waiting = await findConnection(saved.id);
    provider.answer = () => anthropicPage([DEFAULT_MODEL]);
    await check.run(saved.id, { attempts: 2, max_attempts: 5 });

    expect(waiting.state).toBe(ConnectionStates.PENDING);
    expect(waiting.lastCheckError).toBeUndefined();
    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.ACTIVE,
    );
  });

  it("throws nothing of the provider's own text", async () => {
    const saved = await seed();
    const check = await openCheck(
      stubProvider(() => refuse(500, `upstream echoed ${SAVED_KEY}`)),
    );

    const thrown = await check.run(saved.id).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(Error);
    expect(String(thrown)).not.toContain("upstream");
    expect(String(thrown)).not.toContain(SAVED_KEY);
  });

  it("retries an answer the provider's client cannot read", async () => {
    const saved = await seed();
    const check = await openCheck(
      stubProvider(
        () =>
          new Response("<html>gateway</html>", {
            headers: { "content-type": "application/json" },
          }),
      ),
    );

    await expect(check.run(saved.id)).rejects.toThrow("could not be reached");
    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.PENDING,
    );
  });

  it("rejects a pending key on the last attempt with a plain text", async () => {
    const saved = await seed();
    const check = await openCheck(
      stubProvider(() => refuse(503, "overloaded")),
    );

    await check.run(saved.id, LAST_ATTEMPT);

    const row = await findConnection(saved.id);
    expect(row.state).toBe(ConnectionStates.REJECTED);
    expect(row.lastCheckError).toBe(UNREACHABLE_ERROR);
  });

  it("leaves a key in use as it is on the last attempt", async () => {
    const live = await seed({
      state: ConnectionStates.ACTIVE,
      secret: LIVE_KEY,
    });
    const check = await openCheck(
      stubProvider(() => refuse(503, "overloaded")),
    );

    await check.run(live.id, LAST_ATTEMPT);

    const row = await findConnection(live.id);
    expect(row.state).toBe(ConnectionStates.ACTIVE);
    expect(row.lastCheckError).toBeUndefined();
    expect(check.readLogLines()).toContainEqual(
      expect.objectContaining({ level: "warn", outcome: "unreachable" }),
    );
  });
});

describe("a host that answers a page of its own", () => {
  it("proves no key, so the saved key is rejected", async () => {
    const saved = await seed();
    const check = await openCheck(
      stubProvider(() => new Response("<html>sign in</html>")),
    );

    await check.run(saved.id);

    const row = await findConnection(saved.id);
    expect(row.state).toBe(ConnectionStates.REJECTED);
    expect(row.lastCheckError).toContain("answered no model list");
  });
});

describe("a check whose row is not there to check", () => {
  it("stands down for a row replaced before the check ran", async () => {
    const replaced = await seed();
    await shared.raw("delete from connection where id = $1", [replaced.id]);
    const provider = passes();
    const check = await openCheck(provider);

    await check.run(replaced.id);

    expect(provider.requests).toEqual([]);
    expect(await listConnections()).toEqual([]);
  });

  it.each([ConnectionStates.RETIRED, ConnectionStates.REJECTED])(
    "stands down for a %s row",
    async (state) => {
      const row = await seed({ state });
      const provider = passes();
      const check = await openCheck(provider);

      await check.run(row.id);

      expect(provider.requests).toEqual([]);
      expect((await findConnection(row.id)).state).toBe(state);
    },
  );

  it("drops a payload that names no Connection", async () => {
    const provider = passes();
    const check = await openCheck(provider);

    await check.run("not-a-connection-id");

    expect(provider.requests).toEqual([]);
    expect(check.readLogLines()).toContainEqual(
      expect.objectContaining({
        level: "error",
        msg: "check-connection: malformed payload dropped: connection_id is not a valid Connection id",
      }),
    );
  });
});

describe("a saved key that does not open here", () => {
  it("is rejected unsent when it was saved for another origin", async () => {
    const saved = await seed({ host: "https://gateway.example.test" });
    const provider = passes();
    const check = await openCheck(provider);

    await check.run(saved.id);

    const row = await findConnection(saved.id);
    expect(provider.requests).toEqual([]);
    expect(row.state).toBe(ConnectionStates.REJECTED);
    expect(row.lastCheckError).toBe(
      "the anthropic Connection does not open on this instance, so its key was not checked: save the key again",
    );
  });

  it("is rejected unsent when this instance lacks its settings key", async () => {
    const saved = await seed();
    const provider = passes();
    const check = await openCheck(provider, {
      keyProvider: createEnvKeyProvider({
        [KEY_REF]: randomBytes(32).toString("base64"),
      }),
    });

    await check.run(saved.id);

    expect(provider.requests).toEqual([]);
    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.REJECTED,
    );
  });

  it("marks a key in use failing with the settings key's fixed reason", async () => {
    const checkedAt = new Date("2026-12-01T00:00:00.000Z");
    const live = await seed({
      state: ConnectionStates.ACTIVE,
      lastCheckAt: checkedAt,
    });
    const provider = passes();
    const check = await openCheck(provider, {
      keyProvider: createEnvKeyProvider({
        [KEY_REF]: randomBytes(32).toString("base64"),
      }),
    });

    await check.run(live.id);

    const row = await findConnection(live.id);
    expect(provider.requests).toEqual([]);
    expect(row.state).toBe(ConnectionStates.FAILING);
    expect(row.lastCheckError).toBe(UNOPENABLE_ERRORS[UnopenableReasons.SEAL]);
    expect(row.lastCheckAt).toEqual(checkedAt);
    expect(
      check.readLogLines().filter((line) => line["outcome"] === "unopened"),
    ).toEqual([
      expect.objectContaining({
        level: "warn",
        evt: "connection.check",
        connectionType: ConnectionTypes.ANTHROPIC,
        connectionId: live.id,
        reason: UnopenableReasons.SEAL,
        marked: true,
      }),
    ]);
  });
});

describe("a check of the key in use", () => {
  it("marks a key the provider refuses failing and keeps its secret", async () => {
    const live = await seed({
      state: ConnectionStates.ACTIVE,
      secret: LIVE_KEY,
    });
    const check = await openCheck(
      stubProvider(() => refuse(401, "invalid x-api-key")),
    );

    await check.run(live.id);

    const row = await findConnection(live.id);
    expect(row.state).toBe(ConnectionStates.FAILING);
    expect(row.lastCheckError).toContain("invalid x-api-key");
    expect(await readSealedSecret(live.id)).toEqual(expect.any(String));
  });

  it("puts a failing key that passes back in use", async () => {
    const failing = await seed({
      state: ConnectionStates.FAILING,
      secret: LIVE_KEY,
      lastCheckError: "invalid x-api-key",
    });
    const check = await openCheck(passes());

    await check.run(failing.id);

    const row = await findConnection(failing.id);
    expect(row.state).toBe(ConnectionStates.ACTIVE);
    expect(row.lastCheckError).toBeUndefined();
  });
});

interface ListedModel {
  readonly id: string;
  readonly line: string;
  readonly answersSchema: boolean;
}

/** A page whose models say what Anthropic's list says of each. */
function describedPage(models: readonly ListedModel[]): Response {
  return json({
    data: models.map((model) => ({
      type: "model",
      id: model.id,
      display_name: `Claude ${model.id}`,
      created_at: "2026-02-03T00:00:00Z",
      lifecycle: "active",
      line: model.line,
      capabilities: {
        structured_outputs: { supported: model.answersSchema },
      },
    })),
    has_more: false,
    first_id: models[0]?.id ?? null,
    last_id: models.at(-1)?.id ?? null,
  });
}

const DESCRIBED: readonly ListedModel[] = [
  { id: DEFAULT_MODEL, line: "opus", answersSchema: true },
  { id: "claude-opus-older", line: "opus", answersSchema: true },
  { id: "claude-text-only", line: "haiku", answersSchema: false },
];

function describes(): Provider {
  return stubProvider(() => describedPage(DESCRIBED));
}

function readStoredModels(
  type: ProviderConnectionType = ConnectionTypes.ANTHROPIC,
): Promise<ProviderModelListing> {
  return createProviderModelStore(shared.handle).list(type);
}

/** A list stored before the check under test, to see whether the check moves it. */
async function seedStoredModel(): Promise<void> {
  await seedProviderModels(shared.handle, ConnectionTypes.ANTHROPIC, [
    { id: "claude-stored-earlier", rank: 0, isLead: true },
  ]);
}

/** A provider that lists `DESCRIBED`, with `change` made to the rows while the list call is out. */
function listsWhile(change: () => Promise<unknown>): Provider {
  const listed = describes();
  let isChanged = false;
  return {
    ...listed,
    fetch: async (input, init) => {
      if (!isChanged) {
        isChanged = true;
        await change();
      }
      return listed.fetch(input, init);
    },
  };
}

/** A provider that lists `DESCRIBED` and answers `model` by id with a 404. */
function lacksModel(model: string): Provider {
  return stubProvider((path) =>
    path.startsWith("/v1/models?")
      ? describedPage(DESCRIBED)
      : refuse(404, `model: ${model}`),
  );
}

/** The type's live row and a saved key behind it, its check queued. */
async function seedLiveAndSaved(): Promise<{
  readonly live: ConnectionSummary;
  readonly saved: ConnectionSummary;
}> {
  const live = await seed({ state: ConnectionStates.ACTIVE, secret: LIVE_KEY });
  const saved = await seed();
  return { live, saved };
}

describe("the model list a check reads", () => {
  it("is stored in the provider's order with its lead group", async () => {
    const saved = await seed();
    const check = await openCheck(describes());

    await check.run(saved.id);

    const stored = await readStoredModels();
    expect(stored.refreshedAt).toBeInstanceOf(Date);
    expect(stored.models).toEqual([
      {
        id: DEFAULT_MODEL,
        displayName: `Claude ${DEFAULT_MODEL}`,
        releasedAt: new Date("2026-02-03T00:00:00Z"),
        line: "opus",
        lifecycle: "active",
        rank: 0,
        isLead: true,
      },
      {
        id: "claude-opus-older",
        displayName: "Claude claude-opus-older",
        releasedAt: new Date("2026-02-03T00:00:00Z"),
        line: "opus",
        lifecycle: "active",
        rank: 1,
        isLead: false,
      },
    ]);
  });

  it("is stored when the key in use cannot use the model in effect", async () => {
    const live = await seed({
      state: ConnectionStates.ACTIVE,
      secret: LIVE_KEY,
    });
    const check = await openCheck(lacksModel("claude-gone"), {
      file: { provider: "anthropic", model: "claude-gone" },
    });

    await check.run(live.id);

    expect((await findConnection(live.id)).state).toBe(
      ConnectionStates.FAILING,
    );
    const stored = await readStoredModels();
    expect(stored.models.map((model) => model.id)).toEqual([
      DEFAULT_MODEL,
      "claude-opus-older",
    ]);
  });

  it("leaves the key in use's list alone when a saved key is rejected", async () => {
    await seedStoredModel();
    const { live, saved } = await seedLiveAndSaved();
    const check = await openCheck(lacksModel("claude-gone"), {
      file: { provider: "anthropic", model: "claude-gone" },
    });

    await check.run(saved.id);

    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.REJECTED,
    );
    expect((await findConnection(live.id)).state).toBe(ConnectionStates.ACTIVE);
    const stored = await readStoredModels();
    expect(stored.models.map((model) => model.id)).toEqual([
      "claude-stored-earlier",
    ]);
  });

  it("settles the key before a failed store of the list is tried again", async () => {
    const saved = await seed();
    const check = await openCheck(describes(), {
      models: {
        replace: () => Promise.reject(new Error("the store is down")),
        clear: () => Promise.resolve(),
      },
    });

    await expect(check.run(saved.id)).rejects.toThrow("the store is down");

    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.ACTIVE,
    );
  });

  it("replaces the list stored before it", async () => {
    await seedStoredModel();
    const saved = await seed();
    const check = await openCheck(describes());

    await check.run(saved.id);

    const stored = await readStoredModels();
    expect(stored.models.map((model) => model.id)).not.toContain(
      "claude-stored-earlier",
    );
  });

  it("leaves the stored list as it is when the provider refuses the key", async () => {
    await seedStoredModel();
    const saved = await seed();
    const check = await openCheck(
      stubProvider(() => refuse(401, "invalid x-api-key")),
    );

    await check.run(saved.id);

    const stored = await readStoredModels();
    expect(stored.models.map((model) => model.id)).toEqual([
      "claude-stored-earlier",
    ]);
  });

  it("leaves the stored list as it is when the provider does not answer", async () => {
    await seedStoredModel();
    const saved = await seed();
    const check = await openCheck(
      stubProvider(() => refuse(503, "overloaded")),
    );

    await expect(check.run(saved.id)).rejects.toThrow("could not be reached");

    const stored = await readStoredModels();
    expect(stored.models.map((model) => model.id)).toEqual([
      "claude-stored-earlier",
    ]);
  });

  it("is stored under the provider it came from and no other", async () => {
    const saved = await seed();
    const check = await openCheck(describes());

    await check.run(saved.id);

    const other = await readStoredModels(ConnectionTypes.OPENAI);
    expect(other.models).toEqual([]);
    expect(other.refreshedAt).toBeUndefined();
  });

  it("is stored again by a check of the key in use, which stamps the check", async () => {
    await seedStoredModel();
    const live = await seed({
      state: ConnectionStates.ACTIVE,
      secret: LIVE_KEY,
    });
    const check = await openCheck(describes());

    await check.run(live.id);

    const row = await findConnection(live.id);
    expect(row.state).toBe(ConnectionStates.ACTIVE);
    expect(row.lastCheckAt).toBeInstanceOf(Date);
    const stored = await readStoredModels();
    expect(stored.models.map((model) => model.id)).toEqual([
      DEFAULT_MODEL,
      "claude-opus-older",
    ]);
  });

  it("is left alone by a check of a key retired while the provider listed", async () => {
    await seedStoredModel();
    const before = await readStoredModels();
    const { live, saved } = await seedLiveAndSaved();
    const check = await openCheck(
      listsWhile(() => createConnectionStore(shared.handle).activate(saved.id)),
    );

    await check.run(live.id);

    expect((await findConnection(live.id)).state).toBe(
      ConnectionStates.RETIRED,
    );
    expect(await readStoredModels()).toEqual(before);
  });

  it("is left alone by a check of a key removed while the provider listed", async () => {
    await seedStoredModel();
    const before = await readStoredModels();
    const live = await seed({
      state: ConnectionStates.ACTIVE,
      secret: LIVE_KEY,
    });
    const check = await openCheck(
      listsWhile(() =>
        createConnectionStore(shared.handle).remove(ConnectionTypes.ANTHROPIC),
      ),
    );

    await check.run(live.id);

    expect((await findConnection(live.id)).state).toBe(
      ConnectionStates.RETIRED,
    );
    expect(await readStoredModels()).toEqual(before);
  });

  it("is left alone when the key is retired between verdict and write", async () => {
    await seedStoredModel();
    const before = await readStoredModels();
    const { live, saved } = await seedLiveAndSaved();
    const models = createProviderModelStore(shared.handle);
    const check = await openCheck(describes(), {
      models: {
        replace: async (...args) => {
          await createConnectionStore(shared.handle).activate(saved.id);
          return models.replace(...args);
        },
        clear: (checked) => models.clear(checked),
      },
    });

    await check.run(live.id);

    expect((await findConnection(live.id)).state).toBe(
      ConnectionStates.RETIRED,
    );
    expect(await readStoredModels()).toEqual(before);
  });
});
