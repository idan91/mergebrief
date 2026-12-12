import { describe, expect, it } from "vitest";
import { InstanceConfigKeys } from "types/instance-config";
import {
  GeneratorConfigSchema,
  type GeneratorConfig,
} from "../src/config/generator-config";
import {
  composeGeneratorConfig,
  FILE_ONLY_GENERATOR_KEYS,
  GENERATOR_SETTING_KEY,
  listGeneratorSeeds,
  listUnreadableGeneratorKeys,
  readGeneratorSettings,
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
        apiKeyEnv: "MY_ROUTER_KEY",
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

  it("are each stored as a setting or kept from the file, for every provider", () => {
    const classified = new Set([
      ...STORED_BLOCK_KEYS,
      ...FILE_ONLY_GENERATOR_KEYS,
    ]);

    for (const options of GeneratorConfigSchema.options) {
      const unclassified = Object.keys(options.shape).filter(
        (key) => !classified.has(key),
      );
      expect(unclassified).toEqual([]);
    }
  });
});
