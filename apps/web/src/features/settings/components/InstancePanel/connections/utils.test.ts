import { ApiErrorCodes } from "contract";
import { describe, expect, it } from "vitest";
import {
  ConfigValueTypes,
  ConnectionStates,
  ConnectionTypes,
  InstanceConfigKeys,
  KeyLocations,
  type InstanceConfigKey,
} from "types";

import { ApiError } from "@web/data/apiFetch";
import { appI18n } from "@web/i18n/I18nProvider";
import { UnknownValues } from "@web/utils/open-enum/types";
import { MODEL_PROVIDERS } from "../../../consts";
import type {
  ConnectionEntry,
  ConnectionsReadout,
  InstanceConfigEntry,
} from "../../../types";
import {
  HOST_CREDENTIALS,
  KEY_UNAVAILABLE,
  NOT_OPERATOR,
  PASSPHRASE_LOCKED,
  REMOVE_UNCONFIRMED,
  SAVE_UNCONFIRMED,
  SECRET_INVALID,
  SIGNED_OUT,
} from "./consts";
import {
  ConnectionActions,
  ConnectionStatuses,
  ConnectionWrites,
} from "./types";
import {
  buildHostRow,
  buildProviderRow,
  explainConnectionFailure,
  listLeftoverVariables,
  listSettledChecks,
  listTypeRows,
  readGeneratorProvider,
  readHostVariable,
  readProvider,
} from "./utils";

const t = appI18n.t;
const NOW_MS = Date.parse("2026-12-10T12:00:00Z");
const HOUR_MS = 60 * 60 * 1000;
const VIEWER_ID = "4012345";
const CONTEXT = {
  name: "Anthropic",
  nowMs: NOW_MS,
  locale: "en",
  viewerId: VIEWER_ID,
  hostVariable: undefined,
};

function makeRow(overrides: Partial<ConnectionEntry> = {}): ConnectionEntry {
  return {
    id: "1",
    type: ConnectionTypes.ANTHROPIC,
    host: "api.anthropic.com",
    state: ConnectionStates.ACTIVE,
    lastFour: "9c1d",
    setAt: "2026-12-01T09:00:00Z",
    ...overrides,
  };
}

function hoursAgo(hours: number): string {
  return new Date(NOW_MS - hours * HOUR_MS).toISOString();
}

function makeEntries(
  pairs: readonly (readonly [
    InstanceConfigKey,
    Partial<InstanceConfigEntry>,
  ])[],
): ReadonlyMap<InstanceConfigKey, InstanceConfigEntry> {
  return new Map(
    pairs.map(([key, entry]) => [
      key,
      { key, livesIn: KeyLocations.FILE, ...entry },
    ]),
  );
}

function refuse(code: ApiError["code"], status: number): ApiError {
  return new ApiError(code, status, "/api/instance-settings/connections/x");
}

describe("readProvider", () => {
  it("says nothing is connected when the type holds no row", () => {
    expect(readProvider(t, [], CONTEXT)).toEqual({
      status: ConnectionStatuses.NOT_CONNECTED,
      detail: "A model provider the generator can use.",
      action: ConnectionActions.CONNECT,
      removable: false,
      refusal: undefined,
      hostVariable: undefined,
    });
  });

  it("names the variable the worker reads once for a type with no row", () => {
    const context = { ...CONTEXT, hostVariable: "ANTHROPIC_API_KEY" };
    const reading = readProvider(t, [], context);
    expect(reading.detail).toBe(
      "No key saved. The next worker start reads ANTHROPIC_API_KEY once if the generator uses Anthropic.",
    );
    expect(reading.hostVariable).toBe("ANTHROPIC_API_KEY");
  });

  it("checks a first key without naming one in use", () => {
    const reading = readProvider(
      t,
      [makeRow({ state: ConnectionStates.PENDING })],
      CONTEXT,
    );
    expect(reading.status).toBe(ConnectionStatuses.CHECKING);
    expect(reading.detail).toBe("Checking the key with Anthropic.");
    expect(reading.action).toBe(ConnectionActions.REPLACE);
    expect(reading.removable).toBe(true);
  });

  it("names the key in use while a new one is checked", () => {
    const rows = [
      makeRow({ id: "2", state: ConnectionStates.PENDING, lastFour: "77ab" }),
      makeRow({ state: ConnectionStates.ACTIVE }),
    ];
    expect(readProvider(t, rows, CONTEXT).detail).toBe(
      "Checking the new key with Anthropic. The key ending 9c1d stays in use until it passes.",
    );
  });

  it("puts a check before a failing key in use", () => {
    const rows = [
      makeRow({ id: "2", state: ConnectionStates.PENDING }),
      makeRow({ state: ConnectionStates.FAILING }),
    ];
    expect(readProvider(t, rows, CONTEXT).status).toBe(
      ConnectionStatuses.CHECKING,
    );
  });

  it("says the provider's words for a failing key in use", () => {
    const failing = makeRow({
      state: ConnectionStates.FAILING,
      lastCheckAt: hoursAgo(0.15),
      lastCheckError: "invalid x-api-key",
    });
    expect(readProvider(t, [failing], CONTEXT)).toEqual({
      status: ConnectionStatuses.FAILING,
      detail: "invalid x-api-key",
      action: ConnectionActions.REPLACE,
      removable: true,
      refusal: {
        lead: "Anthropic refused this key 9 minutes ago",
        words: "invalid x-api-key",
      },
      hostVariable: undefined,
    });
  });

  it("falls back to a plain refusal when the provider said nothing", () => {
    const failing = makeRow({ state: ConnectionStates.FAILING });
    const reading = readProvider(t, [failing], CONTEXT);
    expect(reading.detail).toBe("Anthropic refused this key.");
    expect(reading.refusal).toEqual({
      lead: "Anthropic refused this key.",
      words: undefined,
    });
  });

  it("keeps the key in use connected when its replacement was refused", () => {
    const rows = [
      makeRow({
        id: "2",
        state: ConnectionStates.REJECTED,
        lastFour: "",
        lastCheckAt: hoursAgo(1),
        lastCheckError: "invalid x-api-key",
      }),
      makeRow({ state: ConnectionStates.ACTIVE }),
    ];
    const reading = readProvider(t, rows, CONTEXT);
    expect(reading.status).toBe(ConnectionStatuses.CONNECTED);
    expect(reading.detail).toBe(
      "Anthropic refused the new key. The key ending 9c1d is still in use.",
    );
    expect(reading.refusal).toEqual({
      lead: "Anthropic refused this key 1 hour ago",
      words: "invalid x-api-key",
    });
  });

  it("says a refused first key and offers to connect again", () => {
    const rejected = makeRow({
      state: ConnectionStates.REJECTED,
      lastFour: "",
      lastCheckError: "invalid x-api-key",
    });
    const reading = readProvider(t, [rejected], CONTEXT);
    expect(reading.status).toBe(ConnectionStatuses.KEY_REFUSED);
    expect(reading.detail).toBe("invalid x-api-key");
    expect(reading.action).toBe(ConnectionActions.CONNECT);
    expect(reading.removable).toBe(true);
  });

  it("says when the replaced key is deleted", () => {
    const rows = [
      makeRow({ id: "2" }),
      makeRow({ state: ConnectionStates.RETIRED, retiredAt: hoursAgo(3) }),
    ];
    expect(readProvider(t, rows, CONTEXT).detail).toBe(
      "Ends in 9c1d, set Dec 1, 2026. The previous key is deleted after tomorrow at 09:00.",
    );
  });

  it("says the key in use, who set it and when it was checked", () => {
    const active = makeRow({ setBy: VIEWER_ID, lastCheckAt: hoursAgo(2) });
    expect(readProvider(t, [active], CONTEXT).detail).toBe(
      "Ends in 9c1d, set Dec 1, 2026 by you, checked 2 hours ago",
    );
  });

  it("leaves out the setter when someone else set the key", () => {
    const active = makeRow({ setBy: "999" });
    expect(readProvider(t, [active], CONTEXT).detail).toBe(
      "Ends in 9c1d, set Dec 1, 2026",
    );
  });

  it("says only the date when the key has no last four", () => {
    const active = makeRow({ lastFour: "", lastCheckAt: hoursAgo(2) });
    expect(readProvider(t, [active], CONTEXT).detail).toBe(
      "Set Dec 1, 2026, checked 2 hours ago",
    );
  });

  it("says a removed key is deleted later today", () => {
    const retired = makeRow({
      state: ConnectionStates.RETIRED,
      retiredAt: hoursAgo(23),
    });
    const reading = readProvider(t, [retired], CONTEXT);
    expect(reading.status).toBe(ConnectionStatuses.NOT_CONNECTED);
    expect(reading.detail).toBe(
      "Removed. The key is deleted after today at 13:00.",
    );
    expect(reading.action).toBe(ConnectionActions.CONNECT);
    expect(reading.removable).toBe(false);
  });

  it("ignores a retired key past its retention", () => {
    const retired = makeRow({
      state: ConnectionStates.RETIRED,
      retiredAt: hoursAgo(25),
    });
    expect(readProvider(t, [retired], CONTEXT).detail).toBe(
      "A model provider the generator can use.",
    );
  });

  it("says a state this page does not know", () => {
    const unknown = makeRow({ state: UnknownValues.UNKNOWN });
    expect(readProvider(t, [unknown], CONTEXT)).toEqual({
      status: ConnectionStatuses.UNKNOWN,
      detail: "This page does not know this state. Reload to update.",
      action: ConnectionActions.REPLACE,
      removable: true,
      refusal: undefined,
      hostVariable: undefined,
    });
  });
});

describe("listTypeRows", () => {
  it("keeps only the rows of one type", () => {
    const anthropic = makeRow();
    const openai = makeRow({ id: "2", type: ConnectionTypes.OPENAI });
    const unknown = makeRow({ id: "3", type: UnknownValues.UNKNOWN });
    expect(
      listTypeRows([anthropic, openai, unknown], ConnectionTypes.OPENAI),
    ).toEqual([openai]);
  });
});

describe("listSettledChecks", () => {
  function readout(...rows: ConnectionEntry[]): ConnectionsReadout {
    return { connections: rows };
  }
  const waiting = makeRow({ id: "7", state: ConnectionStates.PENDING });

  it("says a waiting key that passed", () => {
    const next = readout(makeRow({ id: "7" }));
    expect(listSettledChecks(readout(waiting), next)).toEqual([
      { type: ConnectionTypes.ANTHROPIC, passed: true },
    ]);
  });

  it("says a waiting key that was refused", () => {
    const next = readout(
      makeRow({ id: "7", state: ConnectionStates.REJECTED }),
    );
    expect(listSettledChecks(readout(waiting), next)).toEqual([
      { type: ConnectionTypes.ANTHROPIC, passed: false },
    ]);
  });

  it("says nothing while the key still waits or has gone", () => {
    expect(listSettledChecks(readout(waiting), readout(waiting))).toEqual([]);
    expect(listSettledChecks(readout(waiting), readout())).toEqual([]);
    expect(listSettledChecks(undefined, readout(waiting))).toEqual([]);
  });
});

describe("explainConnectionFailure", () => {
  it("puts a refused key under the field", () => {
    const error = refuse(ApiErrorCodes.CONNECTION_SECRET_INVALID, 400);
    expect(explainConnectionFailure(error, ConnectionWrites.SAVE)).toEqual({
      notice: SECRET_INVALID,
      onField: true,
    });
  });

  it.each([
    [ApiErrorCodes.SETTINGS_KEY_UNAVAILABLE, 500, KEY_UNAVAILABLE],
    [ApiErrorCodes.OPERATOR_ONLY, 403, NOT_OPERATOR],
    [ApiErrorCodes.HUMAN_ONLY, 403, NOT_OPERATOR],
    [ApiErrorCodes.SIGNED_OUT, 401, SIGNED_OUT],
    [ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED, 429, PASSPHRASE_LOCKED],
    [ApiErrorCodes.INTERNAL_ERROR, 500, SAVE_UNCONFIRMED],
  ])("says the %s refusal of a save", (code, status, notice) => {
    expect(
      explainConnectionFailure(refuse(code, status), ConnectionWrites.SAVE),
    ).toEqual({
      notice,
      onField: false,
    });
  });

  it("cannot say whether a save it never heard back from landed", () => {
    expect(
      explainConnectionFailure(new TypeError("fetch"), ConnectionWrites.SAVE),
    ).toEqual({
      notice: SAVE_UNCONFIRMED,
      onField: false,
    });
    expect(
      explainConnectionFailure(new TypeError("fetch"), ConnectionWrites.REMOVE),
    ).toEqual({
      notice: REMOVE_UNCONFIRMED,
      onField: false,
    });
  });
});

describe("readHostVariable", () => {
  it("names the variable the config reads the credential from", () => {
    const entries = makeEntries([
      [
        InstanceConfigKeys.NOTION_TOKEN,
        {
          value: { type: ConfigValueTypes.VARIABLE, variable: "NOTION_TOKEN" },
        },
      ],
      [InstanceConfigKeys.JIRA_TOKEN, {}],
    ]);
    expect(readHostVariable(entries, InstanceConfigKeys.NOTION_TOKEN)).toBe(
      "NOTION_TOKEN",
    );
    expect(
      readHostVariable(entries, InstanceConfigKeys.JIRA_TOKEN),
    ).toBeUndefined();
    expect(
      readHostVariable(entries, InstanceConfigKeys.URL_FALLBACK_TOKEN),
    ).toBeUndefined();
  });
});

describe("readGeneratorProvider", () => {
  it("reads the provider the generator uses", () => {
    const entries = makeEntries([
      [
        InstanceConfigKeys.PROVIDER,
        { value: { type: ConfigValueTypes.SCALAR, scalar: "openrouter" } },
      ],
    ]);
    expect(readGeneratorProvider(entries)).toBe("openrouter");
    expect(readGeneratorProvider(makeEntries([]))).toBeUndefined();
  });
});

describe("listLeftoverVariables", () => {
  it("lists the provider key variables still set on the host", () => {
    const entries = makeEntries([
      [
        InstanceConfigKeys.ANTHROPIC_KEY,
        { leftoverVariable: "ANTHROPIC_API_KEY" },
      ],
      [InstanceConfigKeys.OPENAI_KEY, {}],
      [InstanceConfigKeys.NOTION_TOKEN, { leftoverVariable: "NOTION_TOKEN" }],
    ]);
    expect(listLeftoverVariables(entries)).toEqual(["ANTHROPIC_API_KEY"]);
  });
});

describe("buildProviderRow", () => {
  const [anthropic] = MODEL_PROVIDERS;
  const rowContext = {
    nowMs: NOW_MS,
    locale: "en",
    viewerId: VIEWER_ID,
    generatorProvider: "anthropic",
    entries: makeEntries([]),
  };

  it("names the provider in its action and marks the generator's", () => {
    if (anthropic === undefined) {
      throw new Error("no provider");
    }
    const row = buildProviderRow(t, anthropic, [makeRow()], rowContext);
    expect(row).toMatchObject({
      id: "anthropic",
      name: "Anthropic",
      aside: "used by the generator",
      badge: "Connected",
      badgeColor: "positive",
      actionLabel: "Replace",
      actionName: "Replace the Anthropic key",
      refused: false,
      usedByGenerator: true,
    });
  });

  it("offers to connect a provider the generator does not use", () => {
    if (anthropic === undefined) {
      throw new Error("no provider");
    }
    const context = { ...rowContext, generatorProvider: "openai" };
    const row = buildProviderRow(t, anthropic, [], context);
    expect(row).toMatchObject({
      aside: undefined,
      badge: "Not connected",
      actionLabel: "Connect",
      actionName: "Connect Anthropic",
      usedByGenerator: false,
    });
  });

  it("puts a failing key's line in the refusal ink", () => {
    if (anthropic === undefined) {
      throw new Error("no provider");
    }
    const failing = makeRow({ state: ConnectionStates.FAILING });
    const row = buildProviderRow(t, anthropic, [failing], rowContext);
    expect(row.badge).toBe("Failing");
    expect(row.refused).toBe(true);
  });
});

describe("buildHostRow", () => {
  const [notion, , github] = HOST_CREDENTIALS;

  it("names the variable a credential set on the host is read from", () => {
    if (notion === undefined) {
      throw new Error("no credential");
    }
    const entries = makeEntries([
      [
        InstanceConfigKeys.NOTION_TOKEN,
        {
          value: { type: ConfigValueTypes.VARIABLE, variable: "NOTION_TOKEN" },
        },
      ],
    ]);
    expect(buildHostRow(t, notion, entries)).toEqual({
      id: "notion",
      name: "Notion",
      mark: notion.mark,
      aside: undefined,
      badge: "On the host",
      badgeColor: "neutral",
      detail: "Read from NOTION_TOKEN on the host",
      hostVariable: "NOTION_TOKEN",
      variableLineKey: "instance.connections.detail.readFromCode",
      refused: false,
    });
  });

  it("says what an unset credential is for", () => {
    if (github === undefined) {
      throw new Error("no credential");
    }
    expect(buildHostRow(t, github, makeEntries([]))).toMatchObject({
      aside: "token for pull requests added by URL",
      badge: "Not set",
      detail: "Reads pull requests added by URL.",
      hostVariable: undefined,
    });
  });
});
