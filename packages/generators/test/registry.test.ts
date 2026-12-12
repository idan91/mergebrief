import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COMPOSE_WORKER_RUNTIME } from "../src/config/consts";
import { RUNTIME_MARKER_VAR } from "../src/config/instancePolicy";
import {
  defaultGeneratorConfig,
  FullRegenerations,
  GeneratorConfigSchema,
  Providers,
  validateGeneratorConfig,
} from "../src/config/generator-config";
import { createGenerator, GENERATOR_REGISTRY } from "../src/config/registry";
import { Efforts } from "../src/contract/generation";

/**
 * The registry + construction boundary: static compiled-in registry, config
 * discriminated union derived from it, async
 * createGenerator returning Result. Startup wiring converts to loud boot
 * failures, the library never throws for expected misconfiguration.
 */

const env = { ANTHROPIC_API_KEY: "sk-test-not-a-real-key" };
const deps = { env, failureDir: "out" };

describe("createGenerator plain http base URL", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function collectWarnings(baseUrl: string): Promise<string[]> {
    const warnings: string[] = [];
    const result = await createGenerator(
      { provider: Providers.ANTHROPIC, baseUrl },
      { ...deps, log: (message) => warnings.push(message) },
    );
    expect(result.ok).toBe(true);
    return warnings;
  }

  it("warns that the key and the code travel unencrypted", async () => {
    const warnings = await collectWarnings("http://gateway.internal:4000");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("gateway.internal");
    expect(warnings[0]).toContain("unencrypted");
  });

  it("warns for an openai base URL too", async () => {
    const warnings: string[] = [];
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 401 }));
    await createGenerator(
      {
        provider: Providers.OPENAI,
        model: "gpt-test",
        baseUrl: "http://gateway.internal:4000/v1",
      },
      {
        env: { OPENAI_API_KEY: "sk-test-not-a-real-key" },
        failureDir: "out",
        log: (message) => warnings.push(message),
      },
    );

    const aboutPlainHttp = warnings.filter((message) =>
      message.includes("unencrypted"),
    );
    expect(aboutPlainHttp).toHaveLength(1);
  });

  it("hands the warning to a root that tags it, and logs none", async () => {
    const logged: string[] = [];
    const hosts: string[] = [];
    await createGenerator(
      { provider: Providers.ANTHROPIC, baseUrl: "http://gateway.internal" },
      {
        ...deps,
        log: (message) => logged.push(message),
        onPlainHttp: (warning) => hosts.push(warning.host),
      },
    );

    expect(hosts).toEqual(["gateway.internal"]);
    expect(logged).toEqual([]);
  });

  it.each([
    "https://gateway.example",
    "http://localhost:4000",
    "http://127.0.0.1:4000",
    "http://[::1]:4000",
  ])("stays quiet for %s", async (baseUrl) => {
    expect(await collectWarnings(baseUrl)).toEqual([]);
  });
});

describe("createGenerator", () => {
  it("builds the zero-config default: anthropic, ANTHROPIC_API_KEY, Opus 5.5", async () => {
    const result = await createGenerator(defaultGeneratorConfig, deps);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.origin("medium")).toEqual({
      provider: "anthropic",
      model: "claude-opus-5-5",
      effort: "medium",
    });
  });

  it("rejects an unknown provider naming the valid tokens", async () => {
    const result = await createGenerator({ provider: "gpt-basement" }, deps);
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = result.error.issues.join("; ");
    expect(text).toContain("gpt-basement");
    expect(text).toContain("anthropic");
  });

  it("rejects a missing API key naming the VAR ONLY, never a value", async () => {
    const result = await createGenerator(
      { provider: "anthropic" },
      { env: {}, failureDir: "out" },
    );
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = `${result.error.message} ${result.error.issues.join("; ")}`;
    expect(text).toContain("ANTHROPIC_API_KEY");
    expect(text).not.toContain("sk-");
  });

  it("resolves the key from a custom apiKeyEnv", async () => {
    const result = await createGenerator(
      { provider: "anthropic", apiKeyEnv: "MY_KEY" },
      { env: { MY_KEY: "sk-alt-key" }, failureDir: "out" },
    );
    expect(result.ok).toBe(true);
  });

  it("refuses a key-shaped apiKeyEnv without echoing it", async () => {
    // Misconfiguration that pastes the key VALUE where the var NAME goes:
    // the value must never appear in the error.
    const pastedKey = "sk-ant-api03-oops-a-real-key";
    const result = await createGenerator(
      { provider: "anthropic", apiKeyEnv: pastedKey },
      deps,
    );
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = `${result.error.message} ${result.error.issues.join("; ")}`;
    expect(text).not.toContain(pastedKey);
    expect(text).not.toContain("sk-");
    expect(text).toContain("environment variable NAME");
  });

  it("refuses a lowercase dash-free key in apiKeyEnv without echoing it", async () => {
    const pastedKey = "secret_abcdef0123456789";
    const result = await createGenerator(
      { provider: "anthropic", apiKeyEnv: pastedKey },
      deps,
    );
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = `${result.error.message} ${result.error.issues.join("; ")}`;
    expect(text).not.toContain(pastedKey);
    expect(text).toContain("environment variable NAME");
  });

  it("redacts a non-token unknown provider instead of echoing it", async () => {
    const pastedSecret = "sk-ant-api03-not-a-provider";
    const result = await createGenerator({ provider: pastedSecret }, deps);
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = result.error.issues.join("; ");
    expect(text).not.toContain(pastedSecret);
    expect(text).toContain("(redacted)");
    expect(text).toContain("anthropic");
  });

  it("names the custom apiKeyEnv var when it is unset", async () => {
    const result = await createGenerator(
      { provider: "anthropic", apiKeyEnv: "MY_KEY" },
      { env, failureDir: "out" },
    );
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join("; ")).toContain("MY_KEY");
  });

  it("honors a configured model in the origin", async () => {
    const result = await createGenerator(
      { provider: "anthropic", model: "claude-sonnet-5" },
      deps,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.origin("low").model).toBe("claude-sonnet-5");
  });

  it("rejects unknown keys inside a provider block", async () => {
    const result = await createGenerator(
      { provider: "anthropic", modle: "typo" },
      deps,
    );
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join("; ")).toContain("modle");
  });

  it("redacts a key-shaped unknown config key instead of echoing it", async () => {
    const pastedKey = "sk-ant-api03-oops-as-a-key";
    const result = await createGenerator(
      { provider: "anthropic", [pastedKey]: true },
      deps,
    );
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = result.error.issues.join("; ");
    expect(text).not.toContain(pastedKey);
    expect(text).toContain("(redacted)");
  });

  it("accepts a baseUrl on the anthropic block", () => {
    const result = validateGeneratorConfig({
      provider: "anthropic",
      baseUrl: "https://gateway.example",
    });
    expect(result.ok).toBe(true);
  });

  it("refuses a non-URL anthropic baseUrl naming the key", () => {
    const result = validateGeneratorConfig({
      provider: "anthropic",
      baseUrl: "not a url",
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join("; ")).toContain("baseUrl");
  });

  it.each([
    "https://user:secret@gateway.example/v1",
    "https://user:secret@gateway.example/proxy/v1/",
  ])("refuses an anthropic baseUrl ending in /v1 without echoing it", (url) => {
    const result = validateGeneratorConfig({
      provider: "anthropic",
      baseUrl: url,
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = result.error.issues.join("; ");
    expect(text).toContain("baseUrl: anthropic takes the gateway host root");
    expect(text).not.toContain("secret");
    expect(text).not.toContain("gateway.example");
  });

  it("accepts an anthropic baseUrl with a non-/v1 path", () => {
    const result = validateGeneratorConfig({
      provider: "anthropic",
      baseUrl: "https://gateway.example/anthropic",
    });
    expect(result.ok).toBe(true);
  });

  it("still accepts an openai baseUrl ending in /v1", () => {
    const result = validateGeneratorConfig({
      provider: "openai",
      model: "gpt-test-1",
      baseUrl: "https://gateway.example/v1",
    });
    expect(result.ok).toBe(true);
  });

  it("names the config root when the block is not an object", async () => {
    const result = await createGenerator("anthropic", deps);
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues[0]).toMatch(/^config: /);
  });
});

describe("compose-worker runtime marker", () => {
  const composeEnv = {
    ...env,
    [RUNTIME_MARKER_VAR]: COMPOSE_WORKER_RUNTIME,
  };
  const composeDeps = { env: composeEnv, failureDir: "out" };

  it("refuses harness providers under the marker with the operator's options", async () => {
    for (const provider of [
      Providers.CLAUDE_CODE,
      Providers.CODEX,
      Providers.CURSOR,
    ]) {
      const result = await createGenerator({ provider }, composeDeps);
      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.issues[0]).toContain(
        "not available in the compose worker",
      );
      // The message interpolates HARNESS_PROVIDERS; dropping a member from
      // the set would silently downgrade its refusal to "not found on PATH".
      expect(result.error.issues[0]).toContain("cursor");
      expect(result.error.issues[0]).toContain("MERGEBRIEF_CONFIG");
    }
  });

  it("leaves API providers untouched by the marker", async () => {
    const result = await createGenerator(defaultGeneratorConfig, composeDeps);
    expect(result.ok).toBe(true);
  });
});

describe("effort on the generator block", () => {
  // Minimal valid block per adapter; openai/openrouter require a model.
  const minimalBlocks = [
    { provider: Providers.ANTHROPIC },
    { provider: Providers.CLAUDE_CODE },
    { provider: Providers.CODEX },
    { provider: Providers.OPENAI, model: "gpt-5.2" },
    { provider: Providers.OPENROUTER, model: "anthropic/claude-opus-4.8" },
  ] as const;

  it.each(minimalBlocks)(
    "parses every Efforts member on $provider",
    (block) => {
      for (const effort of Object.values(Efforts)) {
        const parsed = GeneratorConfigSchema.safeParse({ ...block, effort });
        expect(parsed.success).toBe(true);
        if (!parsed.success) {
          continue;
        }
        expect(parsed.data.effort).toBe(effort);
      }
    },
  );

  it("leaves effort undefined when omitted", () => {
    const parsed = GeneratorConfigSchema.safeParse(minimalBlocks[0]);
    expect(parsed.success).toBe(true);
    if (!parsed.success) {
      return;
    }
    expect(parsed.data.effort).toBeUndefined();
  });

  it("rejects an unknown effort with a per-field issue naming effort", () => {
    const result = validateGeneratorConfig({
      provider: "anthropic",
      effort: "max",
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = result.error.issues.join("; ");
    expect(text).toContain("effort");
    expect(text).not.toContain("max");
  });

  it("still rejects unknown sibling keys next to a valid effort", () => {
    const result = validateGeneratorConfig({
      provider: "anthropic",
      effort: "low",
      efort: "high",
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join("; ")).toContain("efort");
  });
});

describe("detailConcurrency on the generator block", () => {
  const minimalBlocks = [
    { provider: Providers.ANTHROPIC },
    { provider: Providers.CLAUDE_CODE },
    { provider: Providers.CODEX },
    { provider: Providers.OPENAI, model: "gpt-5.2" },
    { provider: Providers.OPENROUTER, model: "anthropic/claude-opus-4.8" },
  ] as const;

  it.each(minimalBlocks)(
    "parses a whole number of at least 1 on $provider",
    (block) => {
      const parsed = GeneratorConfigSchema.safeParse({
        ...block,
        detailConcurrency: 4,
      });
      expect(parsed.success).toBe(true);
      if (!parsed.success) {
        return;
      }
      expect(parsed.data.detailConcurrency).toBe(4);
    },
  );

  it("leaves detailConcurrency undefined when omitted", () => {
    const parsed = GeneratorConfigSchema.safeParse(minimalBlocks[0]);
    expect(parsed.success).toBe(true);
    if (!parsed.success) {
      return;
    }
    expect(parsed.data.detailConcurrency).toBeUndefined();
  });

  it.each([0, -1, 2.5, "8"])("rejects %j naming detailConcurrency", (value) => {
    const result = validateGeneratorConfig({
      provider: "anthropic",
      detailConcurrency: value,
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join("; ")).toContain("detailConcurrency");
  });
});

describe("generation behaviour on the generator block", () => {
  it("leaves revisionNarrative and hugeSpanRatio undefined when omitted", () => {
    const parsed = GeneratorConfigSchema.safeParse({
      provider: Providers.ANTHROPIC,
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) {
      return;
    }
    expect(parsed.data.revisionNarrative).toBeUndefined();
    expect(parsed.data.hugeSpanRatio).toBeUndefined();
  });

  it("parses revisionNarrative as a boolean", () => {
    const parsed = GeneratorConfigSchema.safeParse({
      provider: Providers.OPENAI,
      model: "gpt-5.2",
      revisionNarrative: false,
    });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.revisionNarrative).toBe(false);
  });

  it("parses a hugeSpanRatio above 0 and at most 1", () => {
    for (const ratio of [0.01, 0.5, 1]) {
      const parsed = GeneratorConfigSchema.safeParse({
        provider: Providers.ANTHROPIC,
        hugeSpanRatio: ratio,
      });
      expect(parsed.success && parsed.data.hugeSpanRatio).toBe(ratio);
    }
  });

  it.each([0, -0.2, 1.5])("rejects a hugeSpanRatio of %s", (ratio) => {
    const result = validateGeneratorConfig({
      provider: "anthropic",
      hugeSpanRatio: ratio,
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = result.error.issues.join("; ");
    expect(text).toContain("hugeSpanRatio");
    expect(text).not.toContain("unrecognized");
  });
});

describe("fullRegeneration on the generator block", () => {
  // Minimal valid block per adapter; openai/openrouter require a model.
  const minimalBlocks = [
    { provider: Providers.ANTHROPIC },
    { provider: Providers.CLAUDE_CODE },
    { provider: Providers.CODEX },
    { provider: Providers.OPENAI, model: "gpt-5.2" },
    { provider: Providers.OPENROUTER, model: "anthropic/claude-opus-4.8" },
  ] as const;

  it.each(minimalBlocks)(
    "parses every FullRegenerations member on $provider",
    (block) => {
      for (const value of Object.values(FullRegenerations)) {
        const parsed = GeneratorConfigSchema.safeParse({
          ...block,
          fullRegeneration: value,
        });
        expect(parsed.success).toBe(true);
        if (!parsed.success) {
          continue;
        }
        expect(parsed.data.fullRegeneration).toBe(value);
      }
    },
  );

  it("leaves fullRegeneration undefined when omitted", () => {
    const parsed = GeneratorConfigSchema.safeParse(minimalBlocks[0]);
    expect(parsed.success).toBe(true);
    if (!parsed.success) {
      return;
    }
    expect(parsed.data.fullRegeneration).toBeUndefined();
  });

  it("rejects an unknown value with a per-field issue naming the key", () => {
    const result = validateGeneratorConfig({
      provider: "anthropic",
      fullRegeneration: "sometimes",
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = result.error.issues.join("; ");
    expect(text).toContain("fullRegeneration");
    expect(text).not.toContain("sometimes");
  });

  it.each(["full-regeneration", "force-multi-call"])(
    "refuses the kebab-case spelling %s as an unknown key",
    (kebabKey) => {
      const result = validateGeneratorConfig({
        provider: "anthropic",
        [kebabKey]: "never",
      });
      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.error.issues.join("; ")).toContain(
        `unrecognized key(s): "${kebabKey}"`,
      );
    },
  );

  it("parses forceMultiCall as a boolean", () => {
    const parsed = GeneratorConfigSchema.safeParse({
      provider: Providers.ANTHROPIC,
      forceMultiCall: true,
    });
    expect(parsed.success && parsed.data.forceMultiCall).toBe(true);
  });

  it("still rejects unknown sibling keys next to a valid value", () => {
    const result = validateGeneratorConfig({
      provider: "anthropic",
      fullRegeneration: "never",
      "full-regen": "always",
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join("; ")).toContain("full-regen");
  });
});

const TEST_DIR = new URL("./", import.meta.url);
/** A top-level conformance run, captured by the provider its label opens with. */
const CONTRACT_RUN = /^describeGeneratorContract\(\s*"([a-z-]+)[ "]/gm;

function listContractProviders(): string[] {
  return readdirSync(TEST_DIR)
    .filter((file) => file.endsWith(".test.ts"))
    .flatMap((file) => {
      const text = readFileSync(new URL(file, TEST_DIR), "utf8");
      return [...text.matchAll(CONTRACT_RUN)].map((match) => match[1] ?? "");
    });
}

describe("the conformance suite", () => {
  it("runs once for every registry adapter", () => {
    const runs = listContractProviders().toSorted();

    expect(runs).toEqual(Object.keys(GENERATOR_REGISTRY).toSorted());
  });
});
