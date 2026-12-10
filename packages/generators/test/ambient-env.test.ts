import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as AnthropicModule from "@anthropic-ai/sdk";
import type * as OpenAiModule from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOpenAiCore } from "../src/adapters/openai";
import { createOpenRouterCore } from "../src/adapters/openrouter";
import { Providers } from "../src/config/generator-config";
import { createGenerator } from "../src/config/registry";
import { stubAmbientOpenAiEnv, stubCapturingFetch } from "./helpers";

/**
 * The constructed SDK client shows what each adapter resolved: the admin key
 * never rides the endpoints the adapters call, and the anthropic entry has no
 * boot request to observe its host on.
 */

interface ResolvedClientFields {
  apiKey: string | null;
  logLevel: string | undefined;
  baseURL: string;
  adminAPIKey: string | null;
  organization: string | null;
  project: string | null;
}

const constructedClients = vi.hoisted((): ResolvedClientFields[] => []);

interface ResolvedAnthropicFields {
  apiKey: string | null;
  logLevel: string | undefined;
  baseURL: string;
  authToken: string | null;
}

const constructedAnthropicClients = vi.hoisted(
  (): ResolvedAnthropicFields[] => [],
);

vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof AnthropicModule>();
  class RecordingAnthropic extends actual.Anthropic {
    constructor(options?: AnthropicModule.ClientOptions) {
      super(options);
      constructedAnthropicClients.push(this);
    }
  }
  return {
    ...actual,
    default: RecordingAnthropic,
    Anthropic: RecordingAnthropic,
  };
});

vi.mock("openai", async (importOriginal) => {
  const actual = await importOriginal<typeof OpenAiModule>();
  class RecordingOpenAI extends actual.OpenAI {
    constructor(options?: OpenAiModule.ClientOptions) {
      super(options);
      constructedClients.push(this);
    }
  }
  return { ...actual, default: RecordingOpenAI, OpenAI: RecordingOpenAI };
});

const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function stubRejectingFetch(): typeof fetch {
  return stubCapturingFetch(() => new Response("{}", { status: 401 })).fetch;
}

beforeEach(() => {
  constructedClients.splice(0);
  constructedAnthropicClients.splice(0);
  stubAmbientOpenAiEnv();
  vi.stubEnv("ANTHROPIC_BASE_URL", "https://redirect.invalid");
  vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "canary-auth-token");
  vi.stubEnv("ANTHROPIC_LOG", "debug");
  vi.stubEnv("OPENAI_LOG", "debug");
});

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const PINNED_ACCOUNT = { adminAPIKey: null, organization: null, project: null };

describe("OpenAI SDK clients ignore ambient env", () => {
  it("builds the openai client with no admin key, org or project", async () => {
    await createOpenAiCore({
      apiKey: "test-key",
      model: "gpt-test-1",
      failureDir: makeTempDir("ambient-openai-"),
      provider: "openai",
      fetch: stubRejectingFetch(),
    });

    expect(constructedClients).toHaveLength(1);
    expect(constructedClients[0]).toMatchObject({
      ...PINNED_ACCOUNT,
      baseURL: "https://api.openai.com/v1",
    });
  });

  it("builds the openrouter client with no admin key, org or project", async () => {
    await createOpenRouterCore({
      apiKey: "test-key",
      model: "test-lab/test-model-1",
      failureDir: makeTempDir("ambient-openrouter-"),
      fetch: stubRejectingFetch(),
    });

    expect(constructedClients).toHaveLength(1);
    expect(constructedClients[0]).toMatchObject({
      ...PINNED_ACCOUNT,
      baseURL: "https://openrouter.ai/api/v1",
    });
  });
});

describe("anthropic registry entry host", () => {
  const deps = {
    env: { ANTHROPIC_API_KEY: "test-key" },
    failureDir: "out",
  };

  it("builds the client on the Instance config's baseUrl", async () => {
    const result = await createGenerator(
      { provider: Providers.ANTHROPIC, baseUrl: "https://gateway.example" },
      deps,
    );

    expect(result.ok).toBe(true);
    expect(constructedAnthropicClients).toEqual([
      expect.objectContaining({
        baseURL: "https://gateway.example",
        authToken: null,
      }),
    ]);
  });

  it("builds the client on the canonical host when baseUrl is unset", async () => {
    const result = await createGenerator(
      { provider: Providers.ANTHROPIC },
      deps,
    );

    expect(result.ok).toBe(true);
    expect(constructedAnthropicClients).toEqual([
      expect.objectContaining({
        baseURL: "https://api.anthropic.com",
        authToken: null,
      }),
    ]);
  });
});

describe("SDK clients log at warn whatever the env asks", () => {
  it("pins the openai client's log level", async () => {
    await createOpenAiCore({
      apiKey: "test-key",
      model: "gpt-test-1",
      failureDir: makeTempDir("log-openai-"),
      provider: "openai",
      fetch: stubRejectingFetch(),
    });

    expect(constructedClients[0]?.logLevel).toBe("warn");
  });

  it("pins the openrouter client's log level", async () => {
    await createOpenRouterCore({
      apiKey: "test-key",
      model: "test-lab/test-model-1",
      failureDir: makeTempDir("log-openrouter-"),
      fetch: stubRejectingFetch(),
    });

    expect(constructedClients[0]?.logLevel).toBe("warn");
  });

  it("pins the anthropic client's log level", async () => {
    await createGenerator(
      { provider: Providers.ANTHROPIC },
      { env: { ANTHROPIC_API_KEY: "test-key" }, failureDir: "out" },
    );

    expect(constructedAnthropicClients[0]?.logLevel).toBe("warn");
  });
});

describe("a generator handed its API key", () => {
  const HANDED_KEY = "sk-handed-key-0000000000";
  const ENV_KEY = "sk-env-key-11111111111111";
  const apiKey = {
    value: HANDED_KEY,
    rejectedAdvice: "save a new key for the test Connection",
  };

  /** An env that records every variable read from it. */
  function recordEnvReads(values: Record<string, string>) {
    const reads: string[] = [];
    const env = new Proxy(values, {
      get: (target, name) => {
        if (typeof name === "string") {
          reads.push(name);
        }
        return Reflect.get(target, name);
      },
    });
    return { env, reads };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds the anthropic client on it and reads no key variable", async () => {
    const { env, reads } = recordEnvReads({
      ANTHROPIC_API_KEY: ENV_KEY,
      OTHER_KEY: ENV_KEY,
    });

    const result = await createGenerator(
      { provider: Providers.ANTHROPIC, apiKeyEnv: "OTHER_KEY" },
      { env, failureDir: "out", apiKey },
    );

    expect(result.ok).toBe(true);
    expect(constructedAnthropicClients[0]?.apiKey).toBe(HANDED_KEY);
    expect(reads).toEqual([]);
  });

  it("builds the openai client on it and reads no key variable", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ id: "gpt-test-1" }));
    const { env, reads } = recordEnvReads({ OPENAI_API_KEY: ENV_KEY });

    const result = await createGenerator(
      { provider: Providers.OPENAI, model: "gpt-test-1" },
      { env, failureDir: makeTempDir("handed-openai-"), apiKey },
    );

    expect(result.ok).toBe(true);
    expect(constructedClients[0]?.apiKey).toBe(HANDED_KEY);
    expect(reads).toEqual([]);
  });

  it("builds the openrouter client on it and reads no key variable", async () => {
    vi.stubGlobal("fetch", stubRejectingFetch());
    const { env, reads } = recordEnvReads({ OPENROUTER_API_KEY: ENV_KEY });

    await createGenerator(
      { provider: Providers.OPENROUTER, model: "test-lab/test-model-1" },
      { env, failureDir: makeTempDir("handed-openrouter-"), apiKey },
    );

    expect(constructedClients[0]?.apiKey).toBe(HANDED_KEY);
    expect(reads).toEqual([]);
  });

  it.each([
    [Providers.OPENAI, "gpt-test-1"],
    [Providers.OPENROUTER, "test-lab/test-model-1"],
  ])("a %s refusal of it names no variable", async (provider, model) => {
    vi.stubGlobal("fetch", stubRejectingFetch());

    const result = await createGenerator(
      { provider, model },
      { env: {}, failureDir: makeTempDir("handed-refused-"), apiKey },
    );

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = result.error.issues.join("; ");
    expect(text).toContain("rejected");
    expect(text).toContain("save a new key for the test Connection");
    expect(text).not.toMatch(/apiKeyEnv|variable|API_KEY/);
    expect(text).not.toContain(HANDED_KEY);
  });

  it("a refusal of an env key still names the apiKeyEnv variable", async () => {
    vi.stubGlobal("fetch", stubRejectingFetch());

    const result = await createGenerator(
      { provider: Providers.OPENAI, model: "gpt-test-1" },
      {
        env: { OPENAI_API_KEY: ENV_KEY },
        failureDir: makeTempDir("env-refused-"),
      },
    );

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join("; ")).toContain("apiKeyEnv");
  });

  it("refuses an empty handed key without reading the env", async () => {
    const { env, reads } = recordEnvReads({ ANTHROPIC_API_KEY: ENV_KEY });

    const result = await createGenerator(
      { provider: Providers.ANTHROPIC },
      { env, failureDir: "out", apiKey: { ...apiKey, value: "" } },
    );

    expect(result.ok).toBe(false);
    expect(reads).toEqual([]);
  });
});
