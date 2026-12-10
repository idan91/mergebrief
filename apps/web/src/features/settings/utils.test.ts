import { describe, expect, it } from "vitest";

import { ApiError } from "../../data/apiFetch";
import { CONNECTIONS_POLL_MS } from "./consts";
import {
  SettingsTabIds,
  type ConnectionEntry,
  type SettingsTab,
} from "./types";
import {
  decideConnectionsPollMs,
  deriveEnabledTabs,
  isOperatorOnlyFailure,
  listFailingProviders,
  nameProvider,
  parseSettingsSearch,
  resolveActiveTab,
} from "./utils";

function stubPanel() {
  return null;
}

const TOKENS: SettingsTab = {
  id: SettingsTabIds.TOKENS,
  labelKey: "shell.settingsTabTokens",
  icon: "terminal",
  Panel: stubPanel,
};
const OPERATOR_ONLY: SettingsTab = {
  ...TOKENS,
  labelKey: "shell.settingsHeading",
  requiresOperator: true,
};

describe("parseSettingsSearch", () => {
  it("reads a known tab", () => {
    expect(parseSettingsSearch({ tab: "tokens" })).toEqual({ tab: "tokens" });
  });

  it("reads an unknown or missing tab as no choice", () => {
    expect(parseSettingsSearch({ tab: "billing" })).toEqual({});
    expect(parseSettingsSearch({})).toEqual({});
  });

  it("reads a known Instance sub-tab beside the tab", () => {
    expect(
      parseSettingsSearch({ tab: "instance", section: "connections" }),
    ).toEqual({ tab: "instance", section: "connections" });
  });

  it("reads an unknown sub-tab as no choice and keeps the tab", () => {
    expect(
      parseSettingsSearch({ tab: "instance", section: "billing" }),
    ).toEqual({ tab: "instance" });
  });
});

describe("deriveEnabledTabs", () => {
  it("keeps an Operator-only tab for an Operator", () => {
    expect(deriveEnabledTabs([TOKENS, OPERATOR_ONLY], true)).toEqual([
      TOKENS,
      OPERATOR_ONLY,
    ]);
  });

  it("drops an Operator-only tab for anyone else", () => {
    expect(deriveEnabledTabs([TOKENS, OPERATOR_ONLY], false)).toEqual([TOKENS]);
  });
});

describe("resolveActiveTab", () => {
  it("opens the asked-for tab the viewer may open", () => {
    expect(resolveActiveTab([TOKENS], SettingsTabIds.TOKENS)).toBe(TOKENS);
  });

  it("falls back to the first tab for one the viewer may not open", () => {
    expect(resolveActiveTab([TOKENS], SettingsTabIds.INSTANCE)).toBe(TOKENS);
  });

  it("refuses a registry with no tab the viewer may open", () => {
    expect(() => resolveActiveTab([], undefined)).toThrow("no tab is enabled");
  });

  it("falls back to the first tab when nothing is asked for", () => {
    expect(resolveActiveTab([TOKENS], undefined)).toBe(TOKENS);
  });
});

describe("isOperatorOnlyFailure", () => {
  it("names a refusal for a viewer who is no longer an operator", () => {
    const refused = new ApiError("operator-only", 403, "/api/spend");

    expect(isOperatorOnlyFailure(refused)).toBe(true);
  });

  it("leaves an outage and a plain error to the generic copy", () => {
    const outage = new ApiError("internal-error", 500, "/api/spend");

    expect(isOperatorOnlyFailure(outage)).toBe(false);
    expect(isOperatorOnlyFailure(new Error("network"))).toBe(false);
  });
});

function makeRow(type: string, state: string): ConnectionEntry {
  return {
    id: `${type}-${state}`,
    type: type === "anthropic" ? "anthropic" : "openai",
    host: "api.example",
    state: state === "pending" ? "pending" : "active",
    lastFour: "4f2a",
    setAt: "2026-12-10T09:00:00.000Z",
  };
}

describe("decideConnectionsPollMs", () => {
  it("polls while any type holds a key waiting for its check", () => {
    const readout = {
      connections: [
        makeRow("anthropic", "active"),
        makeRow("openai", "pending"),
      ],
    };

    expect(decideConnectionsPollMs(readout)).toBe(CONNECTIONS_POLL_MS);
  });

  it("stops once nothing waits, and before the first read", () => {
    const readout = { connections: [makeRow("anthropic", "active")] };

    expect(decideConnectionsPollMs(readout)).toBe(false);
    expect(decideConnectionsPollMs(undefined)).toBe(false);
  });
});

function makeEntry(
  type: ConnectionEntry["type"],
  state: ConnectionEntry["state"],
): ConnectionEntry {
  return {
    id: `${type}-${state}`,
    type,
    host: "api.example",
    state,
    lastFour: "4f2a",
    setAt: "2026-12-10T09:00:00.000Z",
  };
}

describe("listFailingProviders", () => {
  it("lists each type whose key in use is failing, in the list's order", () => {
    const readout = {
      connections: [
        makeEntry("openai", "failing"),
        makeEntry("anthropic", "active"),
        makeEntry("openrouter", "failing"),
      ],
    };

    expect(listFailingProviders(readout)).toEqual(["openrouter", "openai"]);
  });

  it("counts a failing key still in use while a new one waits", () => {
    const readout = {
      connections: [
        makeEntry("anthropic", "failing"),
        makeEntry("anthropic", "pending"),
      ],
    };

    expect(listFailingProviders(readout)).toEqual(["anthropic"]);
  });

  it("leaves out a refused or waiting key with no failing one", () => {
    const readout = {
      connections: [
        makeEntry("anthropic", "rejected"),
        makeEntry("openai", "pending"),
        makeEntry("openrouter", "retired"),
      ],
    };

    expect(listFailingProviders(readout)).toEqual([]);
  });

  it("leaves out a type or a state this bundle predates", () => {
    const readout = {
      connections: [
        makeEntry("unknown", "failing"),
        makeEntry("anthropic", "unknown"),
      ],
    };

    expect(listFailingProviders(readout)).toEqual([]);
  });
});

describe("nameProvider", () => {
  it("names a model provider by its brand", () => {
    expect(nameProvider("openrouter")).toBe("OpenRouter");
  });
});
