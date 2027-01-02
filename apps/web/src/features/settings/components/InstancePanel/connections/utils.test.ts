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
import {
  GITHUB_SERVICE,
  MODEL_PROVIDERS,
  TRACKER_SERVICES,
} from "../../../consts";
import {
  SecretKinds,
  type ConnectionEntry,
  type ConnectionsReadout,
  type InstanceConfigEntry,
} from "../../../types";
import { TRACKER_KINDS } from "../TrackerList/consts";
import type { TrackerKindCopy } from "../TrackerList/types";
import {
  EMAIL_INVALID,
  KEY_UNAVAILABLE,
  NOT_OPERATOR,
  PASSPHRASE_LOCKED,
  SECRET_COPY,
  SIGNED_OUT,
  SITE_INVALID,
} from "./consts";
import {
  ConnectionActions,
  ConnectionFields,
  ConnectionStatuses,
  ConnectionWrites,
  type ReadingContext,
} from "./types";
import {
  buildServiceRow,
  buildTrackerServiceRow,
  explainConnectionFailure,
  listSettledChecks,
  listTypeRows,
  readGeneratorProvider,
  readHostVariable,
  readService,
  readServiceBadge,
} from "./utils";

const t = appI18n.t;
const NOW_MS = Date.parse("2026-12-10T12:00:00Z");
const HOUR_MS = 60 * 60 * 1000;
const VIEWER_ID = "4012345";
const KEY_COPY = SECRET_COPY.key;
const TOKEN_COPY = SECRET_COPY.token;
const CONTEXT: ReadingContext = {
  name: "Anthropic",
  copy: KEY_COPY,
  purposeKey: "instance.connections.detail.purpose",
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

describe("readService", () => {
  it("says nothing is connected when the type holds no row", () => {
    expect(readService(t, [], CONTEXT)).toEqual({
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
    const reading = readService(t, [], context);
    expect(reading.detail).toBe(
      "If Anthropic is selected, the worker reads ANTHROPIC_API_KEY once at next startup.",
    );
    expect(reading.hostVariable).toBe("ANTHROPIC_API_KEY");
  });

  it("checks a first key without naming one in use", () => {
    const reading = readService(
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
    expect(readService(t, rows, CONTEXT).detail).toBe(
      "Checking the new key with Anthropic. The key ending 9c1d stays in use until it passes.",
    );
  });

  it("puts a check before a failing key in use", () => {
    const rows = [
      makeRow({ id: "2", state: ConnectionStates.PENDING }),
      makeRow({ state: ConnectionStates.FAILING }),
    ];
    expect(readService(t, rows, CONTEXT).status).toBe(
      ConnectionStatuses.CHECKING,
    );
  });

  it("says the provider's words for a failing key in use", () => {
    const failing = makeRow({
      state: ConnectionStates.FAILING,
      lastCheckAt: hoursAgo(0.15),
      lastCheckError: "invalid x-api-key",
    });
    expect(readService(t, [failing], CONTEXT)).toEqual({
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
    const reading = readService(t, [failing], CONTEXT);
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
    const reading = readService(t, rows, CONTEXT);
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
    const reading = readService(t, [rejected], CONTEXT);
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
    expect(readService(t, rows, CONTEXT).detail).toBe(
      "Ends in 9c1d, set Dec 1, 2026. The previous key is deleted after tomorrow at 09:00.",
    );
  });

  it("says when the latest replaced key is deleted", () => {
    const rows = [
      makeRow({
        id: "1",
        state: ConnectionStates.RETIRED,
        retiredAt: hoursAgo(20),
      }),
      makeRow({
        id: "2",
        state: ConnectionStates.RETIRED,
        retiredAt: hoursAgo(3),
      }),
      makeRow({ id: "3" }),
    ];
    expect(readService(t, rows, CONTEXT).detail).toBe(
      "Ends in 9c1d, set Dec 1, 2026. The previous key is deleted after tomorrow at 09:00.",
    );
  });

  it("says when the latest removed key is deleted", () => {
    const rows = [
      makeRow({
        id: "1",
        state: ConnectionStates.RETIRED,
        retiredAt: hoursAgo(20),
      }),
      makeRow({
        id: "2",
        state: ConnectionStates.RETIRED,
        retiredAt: hoursAgo(3),
      }),
    ];
    expect(readService(t, rows, CONTEXT).detail).toBe(
      "Removed. The key is deleted after tomorrow at 09:00.",
    );
  });

  it("says the key in use, who set it and when it was checked", () => {
    const active = makeRow({ setBy: VIEWER_ID, lastCheckAt: hoursAgo(2) });
    expect(readService(t, [active], CONTEXT).detail).toBe(
      "Ends in 9c1d, set Dec 1, 2026 by you, checked 2 hours ago",
    );
  });

  it("leaves out the setter when someone else set the key", () => {
    const active = makeRow({ setBy: "999" });
    expect(readService(t, [active], CONTEXT).detail).toBe(
      "Ends in 9c1d, set Dec 1, 2026",
    );
  });

  it("says only the date when the key has no last four", () => {
    const active = makeRow({ lastFour: "", lastCheckAt: hoursAgo(2) });
    expect(readService(t, [active], CONTEXT).detail).toBe(
      "Set Dec 1, 2026, checked 2 hours ago",
    );
  });

  it("names no last four for a short key while its replacement is checked", () => {
    const active = makeRow({ lastFour: "" });
    const pending = makeRow({ id: "2", state: ConnectionStates.PENDING });

    expect(readService(t, [pending, active], CONTEXT).detail).toBe(
      "Checking the new key with Anthropic. The current key stays in use until it passes.",
    );
  });

  it("names no last four for a short key whose replacement is refused", () => {
    const active = makeRow({ lastFour: "" });
    const rejected = makeRow({ id: "2", state: ConnectionStates.REJECTED });

    expect(readService(t, [rejected, active], CONTEXT).detail).toBe(
      "Anthropic refused the new key. The current key is still in use.",
    );
  });

  it("says a removed key is deleted later today", () => {
    const retired = makeRow({
      state: ConnectionStates.RETIRED,
      retiredAt: hoursAgo(23),
    });
    const reading = readService(t, [retired], CONTEXT);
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
    expect(readService(t, [retired], CONTEXT).detail).toBe(
      "A model provider the generator can use.",
    );
  });

  it("says a state this page does not know", () => {
    const unknown = makeRow({ state: UnknownValues.UNKNOWN });
    expect(readService(t, [unknown], CONTEXT)).toEqual({
      status: ConnectionStatuses.UNKNOWN,
      detail: "This page does not know this state. Reload to update.",
      action: ConnectionActions.REPLACE,
      removable: true,
      refusal: undefined,
      hostVariable: undefined,
    });
  });
});

describe("buildTrackerServiceRow", () => {
  function findKind(kind: string): TrackerKindCopy {
    const copy = TRACKER_KINDS.find((item) => item.kind === kind);
    if (copy === undefined) {
      throw new Error(`no tracker kind ${kind}`);
    }
    return copy;
  }

  it("says GitHub Issues reads through the App, with no status of its own", () => {
    expect(
      buildTrackerServiceRow(t, findKind("github"), undefined),
    ).toMatchObject({
      id: "github",
      name: "GitHub Issues",
      badge: undefined,
      detail: "Uses the GitHub App installation. No separate token required.",
    });
  });

  it("says what a service is for, with no status, while its token is unread", () => {
    const service = TRACKER_SERVICES.find((item) => item.type === "jira");

    expect(buildTrackerServiceRow(t, findKind("jira"), service)).toMatchObject({
      name: "Jira",
      badge: undefined,
      detail: "Reads tickets from Jira.",
    });
  });
});

describe("readServiceBadge", () => {
  const [notion] = TRACKER_SERVICES;
  if (notion === undefined) {
    throw new Error("no tracker service");
  }

  it("says a type's Connection is in use from its own rows only", () => {
    const rows = [
      makeRow({ state: ConnectionStates.FAILING }),
      makeRow({ id: "2", type: ConnectionTypes.NOTION }),
    ];

    expect(readServiceBadge(t, notion, rows).label).toBe("Connected");
  });

  it("says a type with no row is not connected", () => {
    expect(readServiceBadge(t, notion, [makeRow()]).label).toBe(
      "Not connected",
    );
  });

  it("names a tracker's refused secret as a token", () => {
    const refused = makeRow({
      type: ConnectionTypes.NOTION,
      state: ConnectionStates.REJECTED,
    });

    expect(readServiceBadge(t, notion, [refused]).label).toBe("Token refused");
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
    expect(
      explainConnectionFailure(error, ConnectionWrites.SAVE, KEY_COPY),
    ).toEqual({
      notice: KEY_COPY.secretInvalid,
      field: ConnectionFields.SECRET,
    });
  });

  it.each([
    [
      ApiErrorCodes.CONNECTION_SITE_INVALID,
      SITE_INVALID,
      ConnectionFields.SITE,
    ],
    [
      ApiErrorCodes.CONNECTION_EMAIL_INVALID,
      EMAIL_INVALID,
      ConnectionFields.EMAIL,
    ],
  ])("puts the %s refusal under its field", (code, notice, field) => {
    const error = refuse(code, 400);
    expect(
      explainConnectionFailure(error, ConnectionWrites.SAVE, TOKEN_COPY),
    ).toEqual({ notice, field });
  });

  it.each([
    [ApiErrorCodes.SETTINGS_KEY_UNAVAILABLE, 500, KEY_UNAVAILABLE],
    [ApiErrorCodes.OPERATOR_ONLY, 403, NOT_OPERATOR],
    [ApiErrorCodes.HUMAN_ONLY, 403, NOT_OPERATOR],
    [ApiErrorCodes.SIGNED_OUT, 401, SIGNED_OUT],
    [ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED, 429, PASSPHRASE_LOCKED],
    [ApiErrorCodes.INTERNAL_ERROR, 500, KEY_COPY.saveUnconfirmed],
  ])("says the %s refusal of a save", (code, status, notice) => {
    expect(
      explainConnectionFailure(
        refuse(code, status),
        ConnectionWrites.SAVE,
        KEY_COPY,
      ),
    ).toEqual({
      notice,
      field: undefined,
    });
  });

  it.each([KEY_COPY, TOKEN_COPY])(
    "says a save the server could not read was not saved",
    (copy) => {
      const error = refuse(ApiErrorCodes.INVALID_REQUEST, 400);
      expect(
        explainConnectionFailure(error, ConnectionWrites.SAVE, copy),
      ).toEqual({ notice: copy.saveUnread, field: undefined });
      expect(copy.saveUnread.key).not.toBe(copy.saveUnconfirmed.key);
    },
  );

  it("cannot say whether a save it never heard back from landed", () => {
    const unheard = new TypeError("fetch");
    expect(
      explainConnectionFailure(unheard, ConnectionWrites.SAVE, TOKEN_COPY),
    ).toEqual({
      notice: TOKEN_COPY.saveUnconfirmed,
      field: undefined,
    });
    expect(
      explainConnectionFailure(unheard, ConnectionWrites.REMOVE, KEY_COPY),
    ).toEqual({
      notice: KEY_COPY.removeUnconfirmed,
      field: undefined,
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

describe("buildServiceRow", () => {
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
    const row = buildServiceRow(t, anthropic, [makeRow()], rowContext);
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
    const row = buildServiceRow(t, anthropic, [], context);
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
    const row = buildServiceRow(t, anthropic, [failing], rowContext);
    expect(row.badge).toBe("Failing");
    expect(row.refused).toBe(true);
  });

  it("puts a refused replacement's line in the refusal ink, still connected", () => {
    if (anthropic === undefined) {
      throw new Error("no provider");
    }
    const rejected = makeRow({
      id: "2",
      state: ConnectionStates.REJECTED,
      lastFour: "",
    });
    const row = buildServiceRow(
      t,
      anthropic,
      [rejected, makeRow()],
      rowContext,
    );
    expect(row.badge).toBe("Connected");
    expect(row.detail).toBe(
      "Anthropic refused the new key. The key ending 9c1d is still in use.",
    );
    expect(row.refused).toBe(true);
  });

  it("says a tracker's secret as a token and names a Jira row's site", () => {
    const [notion, jira] = TRACKER_SERVICES;
    if (notion === undefined || jira === undefined) {
      throw new Error("no tracker");
    }
    const refused = makeRow({
      type: ConnectionTypes.NOTION,
      host: "https://api.notion.com",
      state: ConnectionStates.REJECTED,
    });
    expect(buildServiceRow(t, notion, [refused], rowContext)).toMatchObject({
      badge: "Token refused",
      detail: "Notion refused this token.",
      actionName: "Connect Notion",
      site: undefined,
      aside: undefined,
    });
    const live = makeRow({
      type: ConnectionTypes.JIRA,
      host: "https://acme.atlassian.net",
    });
    expect(buildServiceRow(t, jira, [live], rowContext)).toMatchObject({
      actionName: "Replace the Jira token",
      site: "acme",
      aside: "acme.atlassian.net",
    });
  });
});

describe("buildServiceRow for the URL fallback token", () => {
  it("says what the token reads and offers to connect it", () => {
    const row = buildServiceRow(t, GITHUB_SERVICE, [], {
      nowMs: NOW_MS,
      locale: "en",
      viewerId: VIEWER_ID,
      generatorProvider: "anthropic",
      entries: makeEntries([]),
    });

    expect(row).toMatchObject({
      id: "github",
      name: "GitHub",
      aside: undefined,
      badge: "Not connected",
      detail: "Reads pull requests added by URL.",
      actionName: "Connect GitHub",
      copy: SECRET_COPY[SecretKinds.GITHUB_TOKEN],
    });
  });
});
