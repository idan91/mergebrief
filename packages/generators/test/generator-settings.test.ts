import { describe, expect, it } from "vitest";
import { InstanceConfigKeys } from "types/instance-config";
import { Runtimes } from "types/runtime";
import {
  GeneratorConfigSchema,
  harnessTimeoutSchema,
  type GeneratorConfig,
} from "../src/config/generator-config";
import {
  composeGeneratorConfig,
  FILE_ONLY_GENERATOR_KEYS,
  GENERATOR_SETTING_KEY,
  listGeneratorSeeds,
  findConnectionType,
  listProviderKeyVariables,
  listRunnableProviders,
  listUnreadableGeneratorKeys,
  nameProviderKeyVariable,
  readGeneratorSettings,
  refuseUnreadableGeneratorRow,
  resolveConnectionBaseUrl,
  resolveConnectionHost,
  type GeneratorSettings,
} from "../src/config/generator-settings";

const NOT_SET: GeneratorSettings = {
  provider: "anthropic",
  model: undefined,
  effort: undefined,
  fullRegeneration: undefined,
  forceMultiCall: undefined,
  revisionNarrative: undefined,
  detailConcurrency: undefined,
  hugeSpanRatio: undefined,
  timeouts: {
    hardMs: undefined,
    inactivityMs: undefined,
    killGraceMs: undefined,
  },
};

const EVERY_KNOB_KEY = [
  InstanceConfigKeys.FULL_REGENERATION,
  InstanceConfigKeys.FORCE_MULTI_CALL,
  InstanceConfigKeys.REVISION_NARRATIVE,
  InstanceConfigKeys.DETAIL_CONCURRENCY,
  InstanceConfigKeys.HUGE_SPAN_RATIO,
  InstanceConfigKeys.HARD_TIMEOUT,
  InstanceConfigKeys.INACTIVITY_TIMEOUT,
  InstanceConfigKeys.KILL_GRACE,
];

function readRows(rows: Record<string, unknown>) {
  return readGeneratorSettings(new Map(Object.entries(rows)));
}

function storeSeeds(file: GeneratorConfig): Map<string, unknown> {
  return new Map<string, unknown>(listGeneratorSeeds(file));
}

describe("harnessTimeoutSchema", () => {
  it("takes the longest delay a timer holds", () => {
    expect(harnessTimeoutSchema.safeParse(2_147_483_647).success).toBe(true);
  });

  it("refuses a delay a timer would run at once", () => {
    expect(harnessTimeoutSchema.safeParse(2_147_483_648).success).toBe(false);
  });
});

describe("readGeneratorSettings", () => {
  it("reads the provider, model and effort from the generator row", () => {
    const reading = readRows({
      [GENERATOR_SETTING_KEY]: {
        provider: "openai",
        model: "gpt-5.2",
        effort: "high",
      },
    });

    expect(reading.values).toEqual({
      ...NOT_SET,
      provider: "openai",
      model: "gpt-5.2",
      effort: "high",
    });
    expect(reading.unreadableKeys).toEqual([]);
  });

  it("reads a missing generator row as zero-config and names no key", () => {
    const reading = readRows({});

    expect(reading.values).toEqual(NOT_SET);
    expect(reading.unreadableKeys).toEqual([]);
  });

  it.each([
    ["an unknown provider", { provider: "sk-ant-api03-pasted" }],
    ["a field the row does not hold", { provider: "openai", apiKeyEnv: "X" }],
    ["an effort outside the vocabulary", { provider: "codex", effort: "max" }],
    ["an empty model", { provider: "codex", model: "" }],
    ["a row that is not an object", "openai"],
    ["a null row", null],
  ])(
    "reads a generator row with %s as zero-config and names its key",
    (_label, row) => {
      const reading = readRows({ [GENERATOR_SETTING_KEY]: row });

      expect(reading.values).toEqual(NOT_SET);
      expect(reading.unreadableKeys).toEqual([GENERATOR_SETTING_KEY]);
    },
  );

  it("refuses a generator row that does not parse, naming the setting", () => {
    const reading = readRows({ [GENERATOR_SETTING_KEY]: null });

    const refusal = refuseUnreadableGeneratorRow(reading);

    expect(refusal).toMatchObject({
      ok: false,
      error: { issues: [expect.stringMatching(/^generator: /)] },
    });
    expect(refusal).not.toHaveProperty("error.transient");
  });

  it("refuses no reading whose generator row is missing", () => {
    expect(refuseUnreadableGeneratorRow(readRows({}))).toEqual({
      ok: true,
      value: undefined,
    });
  });

  it("names a generator row that does not parse to no first-boot copy", () => {
    const settings = new Map<string, unknown>([
      [GENERATOR_SETTING_KEY, { provider: "x" }],
      [InstanceConfigKeys.DETAIL_CONCURRENCY, "many"],
    ]);

    expect(listUnreadableGeneratorKeys(settings)).toEqual([
      InstanceConfigKeys.DETAIL_CONCURRENCY,
    ]);
  });

  it("reads every knob a row sets", () => {
    const reading = readRows({
      [GENERATOR_SETTING_KEY]: { provider: "claude-code" },
      [InstanceConfigKeys.FULL_REGENERATION]: "on-model-swap",
      [InstanceConfigKeys.FORCE_MULTI_CALL]: true,
      [InstanceConfigKeys.REVISION_NARRATIVE]: false,
      [InstanceConfigKeys.DETAIL_CONCURRENCY]: 3,
      [InstanceConfigKeys.HUGE_SPAN_RATIO]: 0.4,
      [InstanceConfigKeys.HARD_TIMEOUT]: 900_000,
      [InstanceConfigKeys.INACTIVITY_TIMEOUT]: 120_000,
      [InstanceConfigKeys.KILL_GRACE]: 4_000,
    });

    expect(reading.values).toEqual({
      provider: "claude-code",
      model: undefined,
      effort: undefined,
      fullRegeneration: "on-model-swap",
      forceMultiCall: true,
      revisionNarrative: false,
      detailConcurrency: 3,
      hugeSpanRatio: 0.4,
      timeouts: { hardMs: 900_000, inactivityMs: 120_000, killGraceMs: 4_000 },
    });
    expect(reading.unreadableKeys).toEqual([]);
  });

  it("reads a null knob row and a missing one as not set, naming neither", () => {
    const nulls = Object.fromEntries(EVERY_KNOB_KEY.map((key) => [key, null]));

    expect(readRows(nulls)).toEqual({ values: NOT_SET, unreadableKeys: [] });
    expect(readRows({})).toEqual({ values: NOT_SET, unreadableKeys: [] });
  });

  it.each([
    [InstanceConfigKeys.FULL_REGENERATION, "sometimes"],
    [InstanceConfigKeys.FORCE_MULTI_CALL, "yes"],
    [InstanceConfigKeys.REVISION_NARRATIVE, 1],
    [InstanceConfigKeys.DETAIL_CONCURRENCY, 0],
    [InstanceConfigKeys.DETAIL_CONCURRENCY, 2.5],
    [InstanceConfigKeys.HUGE_SPAN_RATIO, 1.5],
    [InstanceConfigKeys.HUGE_SPAN_RATIO, 0],
    [InstanceConfigKeys.HARD_TIMEOUT, -1],
    [InstanceConfigKeys.INACTIVITY_TIMEOUT, "180000"],
    [InstanceConfigKeys.KILL_GRACE, 0.5],
    [InstanceConfigKeys.HARD_TIMEOUT, 2_147_483_648],
  ])("reads an unparseable %s row as not set and names its key", (key, raw) => {
    const reading = readRows({ [key]: raw });

    expect(reading.values).toEqual(NOT_SET);
    expect(reading.unreadableKeys).toEqual([key]);
  });

  it("names every unparseable key of one reading", () => {
    const reading = readRows({
      [GENERATOR_SETTING_KEY]: [],
      [InstanceConfigKeys.KILL_GRACE]: "soon",
    });

    expect(reading.unreadableKeys).toEqual([
      GENERATOR_SETTING_KEY,
      InstanceConfigKeys.KILL_GRACE,
    ]);
  });
});

describe("listUnreadableGeneratorKeys", () => {
  it("names the keys a reading could not parse", () => {
    const settings = new Map<string, unknown>([
      [GENERATOR_SETTING_KEY, { provider: "openai", model: "gpt-5.2" }],
      [InstanceConfigKeys.HUGE_SPAN_RATIO, 7],
    ]);

    expect(listUnreadableGeneratorKeys(settings)).toEqual([
      InstanceConfigKeys.HUGE_SPAN_RATIO,
    ]);
  });
});

describe("listGeneratorSeeds", () => {
  it("seeds every key a full API block sets, with its timeouts not set", () => {
    const seeds = storeSeeds({
      provider: "openai",
      model: "gpt-5.2",
      apiKeyEnv: "MY_OPENAI_KEY",
      baseUrl: "https://llm.internal.example/v1",
      effort: "low",
      fullRegeneration: "always",
      forceMultiCall: true,
      revisionNarrative: false,
      hugeSpanRatio: 0.25,
      detailConcurrency: 2,
    });

    expect(Object.fromEntries(seeds)).toEqual({
      [GENERATOR_SETTING_KEY]: {
        provider: "openai",
        model: "gpt-5.2",
        effort: "low",
      },
      [InstanceConfigKeys.FULL_REGENERATION]: "always",
      [InstanceConfigKeys.FORCE_MULTI_CALL]: true,
      [InstanceConfigKeys.REVISION_NARRATIVE]: false,
      [InstanceConfigKeys.DETAIL_CONCURRENCY]: 2,
      [InstanceConfigKeys.HUGE_SPAN_RATIO]: 0.25,
      [InstanceConfigKeys.HARD_TIMEOUT]: null,
      [InstanceConfigKeys.INACTIVITY_TIMEOUT]: null,
      [InstanceConfigKeys.KILL_GRACE]: null,
    });
  });

  it("seeds every key of an empty block, each knob as not set", () => {
    const seeds = storeSeeds({ provider: "anthropic" });

    expect(seeds.get(GENERATOR_SETTING_KEY)).toEqual({ provider: "anthropic" });
    expect([...seeds.keys()]).toEqual([
      GENERATOR_SETTING_KEY,
      ...EVERY_KNOB_KEY,
    ]);
    for (const key of EVERY_KNOB_KEY) {
      expect(seeds.get(key)).toBeNull();
    }
  });

  it("seeds a harness block's timeouts, the ones it leaves out as not set", () => {
    const seeds = storeSeeds({
      provider: "codex",
      command: "/opt/bin/codex",
      timeouts: { hardMs: 600_000, killGraceMs: 2_000 },
    });

    expect(seeds.get(GENERATOR_SETTING_KEY)).toEqual({ provider: "codex" });
    expect(seeds.get(InstanceConfigKeys.HARD_TIMEOUT)).toBe(600_000);
    expect(seeds.get(InstanceConfigKeys.INACTIVITY_TIMEOUT)).toBeNull();
    expect(seeds.get(InstanceConfigKeys.KILL_GRACE)).toBe(2_000);
  });

  it("seeds rows that read back as the block's own values", () => {
    const reading = readGeneratorSettings(
      storeSeeds({
        provider: "cursor",
        model: "gpt-5.2-high",
        effort: "medium",
        timeouts: { inactivityMs: 30_000 },
        detailConcurrency: 4,
      }),
    );

    expect(reading.unreadableKeys).toEqual([]);
    expect(reading.values).toEqual({
      ...NOT_SET,
      provider: "cursor",
      model: "gpt-5.2-high",
      effort: "medium",
      detailConcurrency: 4,
      timeouts: { ...NOT_SET.timeouts, inactivityMs: 30_000 },
    });
  });
});

describe("composeGeneratorConfig", () => {
  it("keeps the file's file-only keys when its provider is the stored one", () => {
    const composed = composeGeneratorConfig(
      {
        provider: "openrouter",
        model: "anthropic/claude-opus-4.8",
        apiKeyEnv: "MY_ROUTER_KEY",
        providerRouting: { order: ["anthropic"] },
        referer: "https://briefs.example",
        title: "Briefs",
        effort: "high",
        detailConcurrency: 2,
      },
      { ...NOT_SET, provider: "openrouter", model: "openai/gpt-5.2" },
    );

    expect(composed).toEqual({
      ok: true,
      value: {
        provider: "openrouter",
        model: "openai/gpt-5.2",
        providerRouting: { order: ["anthropic"] },
        referer: "https://briefs.example",
        title: "Briefs",
      },
    });
  });

  it("drops the file's file-only keys when the stored provider is another", () => {
    const composed = composeGeneratorConfig(
      {
        provider: "anthropic",
        apiKeyEnv: "MY_ANTHROPIC_KEY",
        baseUrl: "https://gateway.internal.example",
      },
      { ...NOT_SET, provider: "openai", model: "gpt-5.2" },
    );

    expect(composed).toEqual({
      ok: true,
      value: { provider: "openai", model: "gpt-5.2" },
    });
  });

  it("builds stored timeouts and the file's command for a harness provider", () => {
    const composed = composeGeneratorConfig(
      {
        provider: "claude-code",
        command: "/opt/bin/claude",
        timeouts: { hardMs: 1 },
      },
      {
        ...NOT_SET,
        provider: "claude-code",
        timeouts: {
          hardMs: 600_000,
          inactivityMs: undefined,
          killGraceMs: 2_000,
        },
      },
    );

    expect(composed).toEqual({
      ok: true,
      value: {
        provider: "claude-code",
        command: "/opt/bin/claude",
        timeouts: { hardMs: 600_000, killGraceMs: 2_000 },
      },
    });
  });

  it("builds the pinned provider and model in place of the stored ones", () => {
    const composed = composeGeneratorConfig(
      {
        provider: "openai",
        model: "gpt-5.2",
        baseUrl: "https://gateway.internal.example",
      },
      { ...NOT_SET, provider: "openai", model: "gpt-5.2" },
      { provider: "anthropic", model: "claude-opus-5-5" },
    );

    expect(composed).toEqual({
      ok: true,
      value: { provider: "anthropic", model: "claude-opus-5-5" },
    });
  });

  it("keeps the file's file-only keys when its provider is the pinned one", () => {
    const composed = composeGeneratorConfig(
      { provider: "anthropic", baseUrl: "https://gateway.internal.example" },
      { ...NOT_SET, provider: "openai", model: "gpt-5.2" },
      { provider: "anthropic", model: "claude-opus-5-5" },
    );

    expect(composed).toEqual({
      ok: true,
      value: {
        provider: "anthropic",
        model: "claude-opus-5-5",
        baseUrl: "https://gateway.internal.example",
      },
    });
  });

  it("builds a pin with no model on the adapter's default", () => {
    const composed = composeGeneratorConfig(
      { provider: "anthropic" },
      { ...NOT_SET, provider: "anthropic", model: "claude-sonnet-5-5" },
      { provider: "anthropic" },
    );

    expect(composed).toEqual({ ok: true, value: { provider: "anthropic" } });
  });

  it("refuses a pinned provider this release does not know", () => {
    const composed = composeGeneratorConfig(
      { provider: "anthropic" },
      { ...NOT_SET, provider: "anthropic" },
      { provider: "retired", model: "old-model" },
    );

    expect(composed.ok).toBe(false);
  });

  it("builds no timeouts block when no stored timeout is set", () => {
    const composed = composeGeneratorConfig(
      { provider: "codex", timeouts: { hardMs: 5 } },
      { ...NOT_SET, provider: "codex" },
    );

    expect(composed).toEqual({ ok: true, value: { provider: "codex" } });
  });

  it("leaves stored timeouts out of an API provider's block", () => {
    const composed = composeGeneratorConfig(
      { provider: "anthropic" },
      {
        ...NOT_SET,
        timeouts: { hardMs: 600_000, inactivityMs: 1_000, killGraceMs: 500 },
      },
    );

    expect(composed).toEqual({ ok: true, value: { provider: "anthropic" } });
  });

  it("leaves the effort and the worker's knobs out of the built block", () => {
    const composed = composeGeneratorConfig(
      { provider: "anthropic", effort: "low", forceMultiCall: true },
      {
        ...NOT_SET,
        model: "claude-sonnet-5-5",
        effort: "high",
        fullRegeneration: "always",
        forceMultiCall: true,
        revisionNarrative: false,
        detailConcurrency: 2,
        hugeSpanRatio: 0.3,
      },
    );

    expect(composed).toEqual({
      ok: true,
      value: { provider: "anthropic", model: "claude-sonnet-5-5" },
    });
  });

  it("refuses a stored openai provider with no model, naming the field", () => {
    const composed = composeGeneratorConfig(
      { provider: "anthropic", apiKeyEnv: "MY_ANTHROPIC_KEY" },
      { ...NOT_SET, provider: "openai" },
    );

    expect(composed.ok).toBe(false);
    if (composed.ok) {
      return;
    }
    expect(composed.error.issues).toHaveLength(1);
    expect(composed.error.issues[0]).toMatch(/^model: /);
    expect(JSON.stringify(composed.error)).not.toContain("MY_ANTHROPIC_KEY");
  });

  it("refuses a stored model the provider's own schema rejects", () => {
    const composed = composeGeneratorConfig(
      { provider: "cursor" },
      { ...NOT_SET, provider: "cursor", model: "gpt-5.2[high]" },
    );

    expect(composed.ok).toBe(false);
    if (composed.ok) {
      return;
    }
    expect(composed.error.issues[0]).toMatch(/^model: bracket overrides/);
  });
});

describe("the generator block's keys", () => {
  const STORED_BLOCK_KEYS = [
    "provider",
    "model",
    "effort",
    "fullRegeneration",
    "forceMultiCall",
    "revisionNarrative",
    "hugeSpanRatio",
    "detailConcurrency",
    "timeouts",
  ];

  // The provider's Connection holds the key, so the instance reads no name for it.
  const CONNECTION_REPLACED_KEYS = ["apiKeyEnv"];

  it("are each stored, kept from the file or replaced by a Connection", () => {
    const classified = new Set([
      ...STORED_BLOCK_KEYS,
      ...FILE_ONLY_GENERATOR_KEYS,
      ...CONNECTION_REPLACED_KEYS,
    ]);

    for (const options of GeneratorConfigSchema.options) {
      const unclassified = Object.keys(options.shape).filter(
        (key) => !classified.has(key),
      );
      expect(unclassified).toEqual([]);
    }
  });
});

describe("a provider's Connection", () => {
  it.each(["anthropic", "openai", "openrouter"] as const)(
    "holds the %s key",
    (provider) => {
      expect(findConnectionType(provider)).toBe(provider);
    },
  );

  it.each(["claude-code", "codex", "cursor"] as const)(
    "holds nothing for the %s harness",
    (provider) => {
      expect(findConnectionType(provider)).toBeUndefined();
    },
  );
});

describe("listRunnableProviders", () => {
  it("lists the API providers, then the CLI providers, from a checkout", () => {
    expect(listRunnableProviders(undefined)).toEqual([
      "anthropic",
      "openai",
      "openrouter",
      "claude-code",
      "codex",
      "cursor",
    ]);
  });

  it("lists only the API providers in the shipped image", () => {
    expect(listRunnableProviders(Runtimes.COMPOSE_WORKER)).toEqual([
      "anthropic",
      "openai",
      "openrouter",
    ]);
  });

  it("lists every provider for a runtime marker it does not know", () => {
    expect(listRunnableProviders("other")).toHaveLength(6);
  });
});

describe("resolveConnectionBaseUrl", () => {
  it.each([
    ["anthropic", "https://api.anthropic.com"],
    ["openai", "https://api.openai.com/v1"],
    ["openrouter", "https://openrouter.ai/api/v1"],
  ] as const)("is the %s provider's own root with no baseUrl", (type, root) => {
    expect(resolveConnectionBaseUrl(type, { provider: "claude-code" })).toBe(
      root,
    );
  });

  it("is the file's baseUrl as written, path included", () => {
    const root = resolveConnectionBaseUrl("openai", {
      provider: "openai",
      model: "gpt-5.2",
      baseUrl: "https://Gateway.Internal.Example:8443/v1",
    });

    expect(root).toBe("https://Gateway.Internal.Example:8443/v1");
  });

  it("ignores a baseUrl the file sets for another provider", () => {
    const root = resolveConnectionBaseUrl("anthropic", {
      provider: "openai",
      model: "gpt-5.2",
      baseUrl: "https://gateway.internal.example/v1",
    });

    expect(root).toBe("https://api.anthropic.com");
  });
});

describe("resolveConnectionHost", () => {
  it.each([
    ["anthropic", "https://api.anthropic.com"],
    ["openai", "https://api.openai.com"],
    ["openrouter", "https://openrouter.ai"],
  ] as const)(
    "is the %s provider's own origin with no baseUrl",
    (type, host) => {
      expect(resolveConnectionHost(type, { provider: "claude-code" })).toBe(
        host,
      );
    },
  );

  it("is the file's baseUrl origin, host in lower case, no path", () => {
    const host = resolveConnectionHost("openai", {
      provider: "openai",
      model: "gpt-5.2",
      baseUrl: "https://Gateway.Internal.Example:8443/v1",
    });

    expect(host).toBe("https://gateway.internal.example:8443");
  });

  it("tells http from https on one host name", () => {
    const secure = resolveConnectionHost("openai", {
      provider: "openai",
      model: "gpt-5.2",
      baseUrl: "https://gateway.internal.example/v1",
    });
    const plain = resolveConnectionHost("openai", {
      provider: "openai",
      model: "gpt-5.2",
      baseUrl: "http://gateway.internal.example/v1",
    });

    expect(secure).toBe("https://gateway.internal.example");
    expect(plain).toBe("http://gateway.internal.example");
  });

  it("tells a port from the scheme's default one", () => {
    const host = resolveConnectionHost("openai", {
      provider: "openai",
      model: "gpt-5.2",
      baseUrl: "http://gateway.internal.example:443/v1",
    });

    expect(host).toBe("http://gateway.internal.example:443");
  });

  it("ignores a baseUrl the file sets for another provider", () => {
    const host = resolveConnectionHost("openai", {
      provider: "anthropic",
      baseUrl: "https://gateway.internal.example",
    });

    expect(host).toBe("https://api.openai.com");
  });
});

describe("nameProviderKeyVariable", () => {
  const file: GeneratorConfig = {
    provider: "openai",
    model: "gpt-5.2",
    apiKeyEnv: "MY_OPENAI_KEY",
  };

  it("is the file's apiKeyEnv for the file's provider in effect", () => {
    expect(nameProviderKeyVariable("openai", file, "openai")).toBe(
      "MY_OPENAI_KEY",
    );
  });

  it("is the default once another provider is in effect", () => {
    expect(nameProviderKeyVariable("openai", file, "anthropic")).toBe(
      "OPENAI_API_KEY",
    );
  });

  it("is the default for a provider the file does not name", () => {
    expect(nameProviderKeyVariable("anthropic", file, "anthropic")).toBe(
      "ANTHROPIC_API_KEY",
    );
  });

  it("withholds a name not shaped like a variable", () => {
    const pasted: GeneratorConfig = {
      provider: "anthropic",
      apiKeyEnv: "sk-ant-api03-pasted",
    };

    expect(
      nameProviderKeyVariable("anthropic", pasted, "anthropic"),
    ).toBeUndefined();
  });
});

describe("listProviderKeyVariables", () => {
  it("lists each provider's default and the file's own variable", () => {
    const file: GeneratorConfig = {
      provider: "openai",
      model: "gpt-5.2",
      apiKeyEnv: "MY_OPENAI_KEY",
    };

    expect(listProviderKeyVariables(file)).toEqual([
      "ANTHROPIC_API_KEY",
      "OPENAI_API_KEY",
      "OPENROUTER_API_KEY",
      "MY_OPENAI_KEY",
    ]);
  });

  it("leaves out a file name not shaped like a variable", () => {
    const pasted: GeneratorConfig = {
      provider: "anthropic",
      apiKeyEnv: "sk-ant-api03-pasted",
    };

    expect(listProviderKeyVariables(pasted)).toEqual([
      "ANTHROPIC_API_KEY",
      "OPENAI_API_KEY",
      "OPENROUTER_API_KEY",
    ]);
  });

  it("lists the defaults alone for a harness provider", () => {
    expect(listProviderKeyVariables({ provider: "codex" })).toHaveLength(3);
  });
});
