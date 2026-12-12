// The Connections a run reads at its claim: every sealed row opened under
// the host in effect now, and a row that does not open named without
// anything of its secret.
import { randomBytes } from "node:crypto";
import type { GeneratorConfig } from "generators";
import {
  createConnectionStore,
  createEnvKeyProvider,
  type KeyProvider,
} from "persistence";
import { seedConnection, type SeedConnectionInput } from "persistence/testing";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { describe, expect, it, vi } from "vitest";
import { createConnectionSource, UnopenableReasons } from "../src/connections";
import type { ConnectionSource } from "../src/connections";
import { UNOPENABLE_ERRORS } from "../src/connections/consts";
import type { ConnectionSourceOptions } from "../src/connections/types";
import { captureLogger, type CapturedLogger } from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";

const shared = registerSharedPglite();

const KEY_REF = "SETTINGS_KEY_V1";
const KEYS = createEnvKeyProvider({
  [KEY_REF]: randomBytes(32).toString("base64"),
});
const NO_KEYS = createEnvKeyProvider({});
const LIVE_SECRET = "sk-ant-api03-live-key-0123456789abcdef";
const OLD_SECRET = "sk-ant-api03-retired-key-fedcba9876543210";
const ANTHROPIC_HOST = "https://api.anthropic.com";
const FILE: GeneratorConfig = { provider: "anthropic" };

function seed(overrides: Partial<SeedConnectionInput> = {}) {
  return seedConnection(shared.handle, {
    type: ConnectionTypes.ANTHROPIC,
    state: ConnectionStates.ACTIVE,
    secret: LIVE_SECRET,
    host: ANTHROPIC_HOST,
    keyProvider: KEYS,
    keyRef: KEY_REF,
    ...overrides,
  });
}

interface OpenedSource {
  readonly source: ConnectionSource;
  readonly log: CapturedLogger;
}

function openSource(
  fileGenerator: GeneratorConfig = FILE,
  keyProvider: KeyProvider = KEYS,
  overrides: Partial<ConnectionSourceOptions> = {},
): OpenedSource {
  const log = captureLogger();
  const source = createConnectionSource({
    store: createConnectionStore(shared.handle),
    keyProvider,
    fileGenerator,
    log: log.logger,
    ...overrides,
  });
  return { source, log };
}

describe("a Connections reading", () => {
  it("opens every row that holds a secret, whatever its state", async () => {
    const live = await seed();
    const retired = await seed({
      state: ConnectionStates.RETIRED,
      secret: OLD_SECRET,
      setAt: new Date("2026-12-01T00:00:00.000Z"),
    });

    const reading = await openSource().source.read();

    expect(reading).toEqual({
      opened: [
        {
          id: retired.id,
          type: ConnectionTypes.ANTHROPIC,
          state: ConnectionStates.RETIRED,
          host: ANTHROPIC_HOST,
          secret: OLD_SECRET,
        },
        {
          id: live.id,
          type: ConnectionTypes.ANTHROPIC,
          state: ConnectionStates.ACTIVE,
          host: ANTHROPIC_HOST,
          secret: LIVE_SECRET,
        },
      ],
      unopenable: [],
    });
  });

  it("opens a tracker row under its own origin, whatever the provider", async () => {
    await seed({
      type: ConnectionTypes.NOTION,
      host: "https://api.notion.com",
    });
    await seed({
      type: ConnectionTypes.JIRA,
      host: "https://acme.atlassian.net",
    });
    await seed({
      type: ConnectionTypes.GITHUB,
      host: "https://api.github.com",
    });

    const reading = await openSource().source.read();

    expect(reading.opened.map((row) => [row.type, row.host])).toEqual(
      expect.arrayContaining([
        [ConnectionTypes.NOTION, "https://api.notion.com"],
        [ConnectionTypes.JIRA, "https://acme.atlassian.net"],
        [ConnectionTypes.GITHUB, "https://api.github.com"],
      ]),
    );
  });

  it.each([
    [ConnectionTypes.NOTION, "https://notion.example.test"],
    [ConnectionTypes.JIRA, "https://jira.example.com"],
    [ConnectionTypes.GITHUB, "https://github.example.com"],
  ])("does not open a %s row sealed for %s", async (type, host) => {
    const row = await seed({ type, host });

    const reading = await openSource().source.read();

    expect(reading.opened).toEqual([]);
    expect(reading.unopenable).toEqual([
      expect.objectContaining({
        id: row.id,
        reason: UnopenableReasons.HOST_CHANGED,
      }),
    ]);
  });

  it("holds nothing for an instance with no Connection", async () => {
    const reading = await openSource().source.read();

    expect(reading).toEqual({ opened: [], unopenable: [] });
  });

  it("does not open a row saved for another host", async () => {
    const live = await seed();
    const moved: GeneratorConfig = {
      provider: "anthropic",
      baseUrl: "https://gateway.internal.example",
    };

    const reading = await openSource(moved).source.read();

    expect(reading).toEqual({
      opened: [],
      unopenable: [
        {
          id: live.id,
          type: ConnectionTypes.ANTHROPIC,
          state: ConnectionStates.ACTIVE,
          reason: UnopenableReasons.HOST_CHANGED,
        },
      ],
    });
  });

  it("opens a row saved for the file's own gateway host", async () => {
    await seed({ host: "https://gateway.internal.example:8443" });
    const gateway: GeneratorConfig = {
      provider: "anthropic",
      baseUrl: "https://gateway.internal.example:8443",
    };

    const reading = await openSource(gateway).source.read();

    expect(reading.opened.map((row) => row.secret)).toEqual([LIVE_SECRET]);
  });

  it("does not open a row saved for https once the file says http", async () => {
    const live = await seed({ host: "https://gateway.internal.example" });
    const plain: GeneratorConfig = {
      provider: "anthropic",
      baseUrl: "http://gateway.internal.example",
    };

    const reading = await openSource(plain).source.read();

    expect(reading.opened).toEqual([]);
    expect(reading.unopenable).toEqual([
      expect.objectContaining({
        id: live.id,
        reason: UnopenableReasons.HOST_CHANGED,
      }),
    ]);
  });

  it("does not open a row when the settings key is gone", async () => {
    const live = await seed();

    const reading = await openSource(FILE, NO_KEYS).source.read();

    expect(reading.opened).toEqual([]);
    expect(reading.unopenable).toEqual([
      expect.objectContaining({ id: live.id, reason: UnopenableReasons.SEAL }),
    ]);
  });

  it("names an unopenable row by type and id, once, with no secret", async () => {
    const live = await seed();
    const { source, log } = openSource(FILE, NO_KEYS);

    await source.read();
    await source.read();

    const lines = log.readLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      connectionType: ConnectionTypes.ANTHROPIC,
      connectionId: live.id,
      reason: UnopenableReasons.SEAL,
    });
    expect(JSON.stringify(lines)).not.toContain(LIVE_SECRET);
    expect(JSON.stringify(lines)).not.toContain("v1.");
  });

  it("marks a key in use saved for another host failing, naming no host", async () => {
    const live = await seed();
    const moved: GeneratorConfig = {
      provider: "anthropic",
      baseUrl: "https://gateway.internal.example",
    };

    await openSource(moved).source.read();

    const [row] = await createConnectionStore(shared.handle).list();
    expect(row?.id).toBe(live.id);
    expect(row?.state).toBe(ConnectionStates.FAILING);
    expect(row?.lastCheckError).toContain("another host");
    expect(row?.lastCheckError).not.toContain("gateway.internal.example");
    expect(row?.lastCheckError).not.toContain("api.anthropic.com");
  });

  it("marks a key in use failing when its settings key is gone, naming none", async () => {
    await seed();

    await openSource(FILE, NO_KEYS).source.read();

    const [row] = await createConnectionStore(shared.handle).list();
    expect(row?.state).toBe(ConnectionStates.FAILING);
    expect(row?.lastCheckError).toContain("settings key");
    expect(row?.lastCheckError).not.toContain(KEY_REF);
  });

  it("marks a key in use again when its first mark did not land", async () => {
    await seed();
    const store = createConnectionStore(shared.handle);
    const markUnopenable = vi
      .fn(store.markUnopenable)
      .mockRejectedValueOnce(new Error("the database went away"));
    const { source } = openSource(FILE, NO_KEYS, {
      store: { ...store, markUnopenable },
    });

    await expect(source.read()).rejects.toThrow("the database went away");
    await source.read();

    const [row] = await store.list();
    expect(row?.state).toBe(ConnectionStates.FAILING);
  });

  it("asks for the check of a failing row its settings key opens again", async () => {
    await seed({
      type: ConnectionTypes.NOTION,
      host: "https://api.notion.com",
      state: ConnectionStates.FAILING,
      lastCheckError: UNOPENABLE_ERRORS[UnopenableReasons.SEAL],
    });
    const requestCheck = vi.fn();

    await openSource(FILE, KEYS, { requestCheck }).source.read();

    expect(requestCheck).toHaveBeenCalledWith(ConnectionTypes.NOTION);
  });

  it("reads the refusal from the sealed rows, with no second list", async () => {
    await seed({
      type: ConnectionTypes.NOTION,
      host: "https://api.notion.com",
      state: ConnectionStates.FAILING,
      lastCheckError: UNOPENABLE_ERRORS[UnopenableReasons.SEAL],
    });
    const store = createConnectionStore(shared.handle);
    const list = vi.fn(store.list);
    const watched = { ...store, list };
    const requestCheck = vi.fn();

    await openSource(FILE, KEYS, {
      store: watched,
      requestCheck,
    }).source.read();

    expect(requestCheck).toHaveBeenCalledWith(ConnectionTypes.NOTION);
    expect(list).not.toHaveBeenCalled();
  });

  it("asks no check of a failing row its vendor refused", async () => {
    await seed({
      state: ConnectionStates.FAILING,
      lastCheckError: "401 invalid x-api-key",
    });
    const requestCheck = vi.fn();

    await openSource(FILE, KEYS, { requestCheck }).source.read();

    expect(requestCheck).not.toHaveBeenCalled();
  });

  it.each(Object.values(UNOPENABLE_ERRORS))(
    "keeps a fixed refusal naming no key ref or host: %s",
    (error) => {
      expect(error).not.toMatch(/SETTINGS_KEY|https?:\/\//);
    },
  );

  it("leaves a retired row that does not open as it is", async () => {
    await seed({ state: ConnectionStates.RETIRED });

    await openSource(FILE, NO_KEYS).source.read();

    const [row] = await createConnectionStore(shared.handle).list();
    expect(row?.state).toBe(ConnectionStates.RETIRED);
  });

  it("marks a live row failing through the store", async () => {
    const live = await seed();

    const marked = await openSource().source.markFailing(live.id, "401");

    const rows = await createConnectionStore(shared.handle).list();
    expect(marked).toBe(true);
    expect(rows[0]).toMatchObject({
      state: ConnectionStates.FAILING,
      lastCheckError: "401",
    });
  });
});
