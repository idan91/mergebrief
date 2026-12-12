import type { ScalarConfigValue } from "contract";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectionTypes, InstanceConfigKeys, Providers } from "types";

import { ApiError } from "@web/data/apiFetch";
import { appI18n } from "../../../../../i18n/I18nProvider";
import type { InstanceConfigEntry } from "../../../types";
import { makeConnectionEntry } from "../../../test-utils/fixtures";
import {
  canSaveProvider,
  decideRefreshPollMs,
  describeRefreshedAt,
  explainRefreshFailure,
  describeChoice,
  hasRefreshLanded,
  isModelRefused,
  listKeyedProviders,
  listProviderOptions,
  parseGeneratorDraft,
  readCursorOffset,
  readGeneratorChoice,
  isSameChoice,
  toModelSearchPage,
  waitForRefresh,
  writeGeneratorChoice,
} from "./utils";

const t = appI18n.t.bind(appI18n);
function always(): boolean {
  return true;
}

function scalar(scalarValue: string | number): ScalarConfigValue {
  return { type: "scalar", scalar: scalarValue };
}

const KEYS: readonly InstanceConfigEntry[] = [
  {
    key: InstanceConfigKeys.PROVIDER,
    livesIn: "database",
    value: scalar("openai"),
  },
  {
    key: InstanceConfigKeys.MODEL,
    livesIn: "database",
    value: scalar("gpt-5.2"),
  },
  { key: InstanceConfigKeys.EFFORT, livesIn: "default" },
  { key: InstanceConfigKeys.DAILY_CAP, livesIn: "database", value: scalar(9) },
];

describe("readGeneratorChoice", () => {
  it("reads the provider, model and effort, leaving out what is not set", () => {
    expect(readGeneratorChoice(KEYS)).toEqual({
      value: { provider: "openai", model: "gpt-5.2" },
    });
  });

  it("reads nothing where a key holds a value this page cannot read", () => {
    const unknownProvider = [{ ...KEYS[0], value: scalar("gemini") }];
    const listModel = [
      KEYS[0],
      { ...KEYS[1], value: { type: "list", items: ["a"] } },
    ];
    const oddEffort = [KEYS[0], { ...KEYS[2], value: scalar("max") }];

    expect(readGeneratorChoice(unknownProvider as never)).toBeUndefined();
    expect(readGeneratorChoice(listModel as never)).toBeUndefined();
    expect(readGeneratorChoice(oddEffort as never)).toBeUndefined();
    expect(readGeneratorChoice([])).toBeUndefined();
  });
});

describe("writeGeneratorChoice", () => {
  it("writes the three keys and leaves the rest as they were", () => {
    const written = writeGeneratorChoice(KEYS, {
      provider: "anthropic",
      effort: "high",
    });

    expect(written).toEqual([
      { ...KEYS[0], value: scalar("anthropic") },
      { key: InstanceConfigKeys.MODEL, livesIn: "database" },
      { ...KEYS[2], value: scalar("high") },
      KEYS[3],
    ]);
  });
});

describe("parseGeneratorDraft", () => {
  it("saves a trimmed model and leaves an empty one and a default effort out", () => {
    expect(
      parseGeneratorDraft(
        { provider: "anthropic", model: "  ", effort: undefined },
        always,
      ),
    ).toEqual({ ok: true, value: { provider: "anthropic" } });
    expect(
      parseGeneratorDraft(
        { provider: "openai", model: " gpt-5.2 ", effort: "low" },
        always,
      ),
    ).toEqual({
      ok: true,
      value: { provider: "openai", model: "gpt-5.2", effort: "low" },
    });
  });

  it("refuses a provider that cannot be saved now", () => {
    const draft = {
      provider: Providers.ANTHROPIC,
      model: "",
      effort: undefined,
    };

    expect(parseGeneratorDraft(draft, () => false)).toEqual({ ok: false });
  });
});

describe("isModelRefused", () => {
  it("needs a model for OpenAI and OpenRouter only", () => {
    expect(isModelRefused(Providers.OPENAI, "")).toBe(true);
    expect(isModelRefused(Providers.OPENROUTER, "")).toBe(true);
    expect(isModelRefused(Providers.ANTHROPIC, "")).toBe(false);
    expect(isModelRefused(Providers.CODEX, "")).toBe(false);
  });

  it("refuses a bracketed Cursor id, as the CLI does", () => {
    expect(isModelRefused(Providers.CURSOR, "gpt-5[high]")).toBe(true);
    expect(isModelRefused(Providers.CURSOR, "gpt-5.2-high")).toBe(false);
  });
});

describe("the providers a save may name", () => {
  const readout = {
    connections: [
      makeConnectionEntry(ConnectionTypes.OPENAI, "failing"),
      makeConnectionEntry(ConnectionTypes.ANTHROPIC, "pending"),
    ],
  };

  it("counts a key in use, a failing one included, and no other", () => {
    expect([...listKeyedProviders(readout)]).toEqual(["openai"]);
  });

  it("lets a CLI provider through, and any while the keys are unread", () => {
    const keyed = listKeyedProviders(readout);

    expect(canSaveProvider(Providers.ANTHROPIC, keyed)).toBe(false);
    expect(canSaveProvider(Providers.OPENAI, keyed)).toBe(true);
    expect(canSaveProvider(Providers.CODEX, keyed)).toBe(true);
    expect(canSaveProvider(Providers.ANTHROPIC, undefined)).toBe(true);
  });

  it("lists the read's providers in order, each unsaved one with why", () => {
    const options = listProviderOptions(
      ["openai", "unknown", "anthropic"],
      listKeyedProviders(readout),
    );

    expect(options).toEqual([
      { provider: "openai" },
      { provider: "anthropic", unavailableKey: "instance.generator.noKey" },
    ]);
  });
});

describe("isSameChoice", () => {
  it("counts no effort as the worker's medium, and nothing else as the same", () => {
    const saved = { provider: Providers.OPENAI, model: "gpt-5.2" };

    expect(isSameChoice(saved, { ...saved, effort: "medium" })).toBe(true);
    expect(isSameChoice(saved, { ...saved, effort: "high" })).toBe(false);
    expect(isSameChoice(saved, { provider: Providers.OPENAI })).toBe(false);
  });
});

describe("describeChoice", () => {
  it("names the provider and says a default where nothing is set", () => {
    expect(describeChoice(t, { provider: "anthropic" })).toBe(
      "Anthropic, default model, medium effort",
    );
    expect(
      describeChoice(t, {
        provider: "openai",
        model: "gpt-5.2",
        effort: "low",
      }),
    ).toBe("OpenAI, gpt-5.2, low effort");
  });
});

describe("the model search's pages", () => {
  it("carries the next offset as the cursor, and none on the last page", () => {
    const row = { id: "m", isLead: true };
    const page = { refreshedAt: null, hasList: true, items: [row] };

    expect(toModelSearchPage({ ...page, nextOffset: 10 })).toEqual({
      rows: [row],
      nextCursor: "10",
    });
    expect(toModelSearchPage({ ...page, nextOffset: null })).toEqual({
      rows: [row],
    });
    expect(readCursorOffset(undefined)).toBe(0);
    expect(readCursorOffset("20")).toBe(20);
  });
});

describe("the wait after a Refresh", () => {
  it("reads again after half the time waited, within its bounds", () => {
    expect(decideRefreshPollMs(0)).toBe(1_000);
    expect(decideRefreshPollMs(6_000)).toBe(3_000);
    expect(decideRefreshPollMs(40_000)).toBe(8_000);
  });

  it("lands once the list's time moves off the one read before", () => {
    expect(hasRefreshLanded(null, null)).toBe(false);
    expect(
      hasRefreshLanded("2026-12-01T00:00:00Z", "2026-12-01T00:00:00Z"),
    ).toBe(false);
    expect(hasRefreshLanded(null, "2026-12-10T08:00:00Z")).toBe(true);
    expect(
      hasRefreshLanded("2026-12-01T00:00:00Z", "2026-12-10T08:00:00Z"),
    ).toBe(true);
  });
});

describe("waitForRefresh", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads until the list's time moves, and skips a failed read", async () => {
    vi.useFakeTimers();
    const readTime = vi
      .fn<() => Promise<string | null>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce("2026-12-10T09:00:00Z");
    const signal = new AbortController().signal;

    const landed = waitForRefresh({
      before: { refreshedAt: null },
      readTime,
      signal,
    });
    await vi.advanceTimersByTimeAsync(10_000);

    await expect(landed).resolves.toBe(true);
    expect(readTime).toHaveBeenCalledTimes(3);
  });

  it("takes its first read as the start when the time before is unknown", async () => {
    vi.useFakeTimers();
    const readTime = vi
      .fn<() => Promise<string | null>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce("2026-12-01T00:00:00Z")
      .mockResolvedValueOnce("2026-12-01T00:00:00Z")
      .mockResolvedValueOnce("2026-12-10T09:00:00Z");
    const signal = new AbortController().signal;

    const landed = waitForRefresh({ readTime, signal });
    await vi.advanceTimersByTimeAsync(20_000);

    await expect(landed).resolves.toBe(true);
    expect(readTime).toHaveBeenCalledTimes(4);
  });

  it("never lands on the first time it reads when none came before", async () => {
    vi.useFakeTimers();
    const readTime = vi.fn(async () => "2026-12-10T09:00:00Z");
    const signal = new AbortController().signal;

    const slow = waitForRefresh({ readTime, signal });
    await vi.advanceTimersByTimeAsync(80_000);

    await expect(slow).resolves.toBe(false);
  });

  it("reads no more once aborted during its pause", async () => {
    vi.useFakeTimers();
    const readTime = vi.fn(async () => null);
    const controller = new AbortController();

    const stopped = waitForRefresh({
      before: { refreshedAt: null },
      readTime,
      signal: controller.signal,
    });
    controller.abort();
    await vi.advanceTimersByTimeAsync(10_000);

    await expect(stopped).resolves.toBe(false);
    expect(readTime).not.toHaveBeenCalled();
  });

  it("gives up after a minute unmoved, and at once when aborted", async () => {
    vi.useFakeTimers();
    const readTime = vi.fn(async () => null);
    const signal = new AbortController().signal;

    const slow = waitForRefresh({
      before: { refreshedAt: null },
      readTime,
      signal,
    });
    await vi.advanceTimersByTimeAsync(80_000);
    await expect(slow).resolves.toBe(false);

    const controller = new AbortController();
    const stopped = waitForRefresh({
      before: { refreshedAt: null },
      readTime,
      signal: controller.signal,
    });
    controller.abort();
    await expect(stopped).resolves.toBe(false);
  });
});

describe("the Refresh's words", () => {
  it("says each refusal, and a plain failure for anything else", () => {
    const path = "/api/instance-settings/models/openai/refresh";

    expect(
      explainRefreshFailure(new ApiError("model-refresh-too-soon", 429, path)),
    ).toEqual({ key: "pulls.briefError.model-refresh-too-soon" });
    expect(
      explainRefreshFailure(new ApiError("provider-not-connected", 409, path)),
    ).toEqual({ key: "pulls.briefError.provider-not-connected" });
    expect(explainRefreshFailure(new TypeError("offline"))).toEqual({
      key: "instance.generator.refreshFailed",
    });
  });

  it("says when the list was read, or that it never was", () => {
    expect(describeRefreshedAt(t, null, "en-GB")).toBe("List never refreshed");
    expect(describeRefreshedAt(t, "2026-12-10T09:00:00Z", "en-GB")).toMatch(
      /^List refreshed 10 Dec 2026/,
    );
  });
});
