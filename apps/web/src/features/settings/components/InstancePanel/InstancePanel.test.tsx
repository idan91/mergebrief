// @vitest-environment jsdom
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { I18nextProvider } from "react-i18next";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appI18n } from "../../../../i18n/I18nProvider";
import { makeConnectionEntry } from "../../test-utils/fixtures";
import { InstanceSectionIds, type InstanceSectionId } from "../../types";
import { CONNECTIONS_PATH, MODELS_PATH } from "./value-save/test-utils";
import { InstancePanel } from ".";

const fetchMock = vi.fn<typeof fetch>();
const NO_MODELS = {
  provider: "anthropic",
  refreshedAt: null,
  hasList: false,
  total: 0,
  items: [],
  nextOffset: null,
};

const SPEND = {
  startedRuns: 3,
  cap: 50,
  dayStartedAt: "2026-10-19T00:00:00.000Z",
  resetsAt: "2026-10-20T00:00:00.000Z",
};

const CONFIG = {
  revision: "12",
  keys: [
    {
      key: "daily-cap",
      livesIn: "database",
      value: { type: "scalar", scalar: 50 },
    },
    {
      key: "update-check",
      livesIn: "database",
      value: { type: "scalar", scalar: true },
    },
    {
      key: "operators",
      livesIn: "file",
      value: { type: "list", items: ["101", "202"] },
    },
    {
      key: "allowed-users",
      livesIn: "database",
      value: { type: "list", items: ["4100"] },
      leftover: "allowed.users",
    },
    {
      key: "allowed-accounts",
      livesIn: "database",
      value: { type: "list", items: [] },
    },
    {
      key: "settings-passphrase",
      livesIn: "environment",
      value: { type: "scalar", scalar: true },
    },
    {
      key: "provider",
      livesIn: "file",
      value: { type: "scalar", scalar: "anthropic" },
    },
    { key: "model", livesIn: "default" },
    {
      key: "anthropic-key",
      livesIn: "default",
      value: { type: "variable", variable: "ANTHROPIC_API_KEY" },
    },
    { key: "openai-key", livesIn: "file", value: { type: "withheld" } },
    { key: "audit-retention", livesIn: "database" },
    {
      key: "trackers",
      livesIn: "file",
      value: {
        type: "list",
        items: ["jira: acme.atlassian.net", "notion: workspace"],
      },
    },
  ],
  generatorProviders: ["anthropic", "openai", "openrouter"],
};

const ALLOWED = {
  revision: "7",
  users: [{ id: "1", githubId: "4100", login: "cara" }],
  accounts: [],
};

/** The config with no moved key's line left in the file. */
const CONFIG_WITHOUT_LEFTOVERS = {
  ...CONFIG,
  keys: CONFIG.keys.map(({ key, livesIn, value }) => ({ key, livesIn, value })),
};

/** The config with both `allowed` lines left in the file. */
const CONFIG_WITH_TWO_LEFTOVERS = {
  ...CONFIG,
  keys: CONFIG.keys.map((entry) =>
    entry.key === "allowed-accounts"
      ? { ...entry, leftover: "allowed.accounts" }
      : entry,
  ),
};

/** A read whose only key is a provider key the host's environment still sets. */
const CONFIG_WITH_A_LEFTOVER_VARIABLE = {
  ...CONFIG,
  keys: [
    {
      key: "anthropic-key",
      livesIn: "database",
      value: { type: "withheld" },
      leftoverVariable: "ACME_ANTHROPIC_KEY",
    },
  ],
};

function respond(body: object, status = 200): Promise<Response> {
  return Promise.resolve(Response.json(body, { status }));
}

function answer(
  config: () => Promise<Response>,
  connections: () => Promise<Response> = () => respond({ connections: [] }),
): void {
  fetchMock.mockImplementation((input) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url.includes("/api/instance-config")) {
      return config();
    }
    if (url.includes(CONNECTIONS_PATH)) {
      return connections();
    }
    if (url.includes(MODELS_PATH)) {
      return respond(NO_MODELS);
    }
    return url.includes("/api/instance-settings/allowed")
      ? respond(ALLOWED)
      : respond(SPEND);
  });
}

interface MountOptions {
  readonly active?: boolean;
  readonly section?: InstanceSectionId;
  readonly onSectionChange?: (section: InstanceSectionId) => void;
}

function mountPanel(options: MountOptions = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <I18nextProvider i18n={appI18n}>
      <QueryClientProvider client={queryClient}>
        <InstancePanel
          active={options.active ?? true}
          namedByRail
          section={options.section}
          onSectionChange={options.onSectionChange}
        />
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

async function findRow(label: string): Promise<HTMLElement> {
  const term = await screen.findByText(label, { selector: "th[scope=row]" });
  const row = term.parentElement;
  if (row === null) {
    throw new Error(`no row holds ${label}`);
  }
  return row;
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  fetchMock.mockReset();
  focusManager.setFocused(undefined);
});

describe("InstancePanel", () => {
  it("lays the Instance out on five sub-tabs, Overview first", () => {
    answer(() => respond(CONFIG));
    mountPanel();

    const tabs = screen
      .getAllByRole("tab")
      .map((tab) => [tab.textContent, tab.getAttribute("aria-selected")]);
    expect(tabs).toEqual([
      ["Overview", "true"],
      ["Connections", "false"],
      ["Generation", "false"],
      ["Access", "false"],
      ["Data", "false"],
    ]);
  });

  it("keeps the daily runs on Overview beside the keys that live there", async () => {
    answer(() => respond(CONFIG));
    mountPanel();

    expect(
      await screen.findByRole("heading", { name: "Daily runs" }),
    ).toBeTruthy();
    const cap = await screen.findByLabelText<HTMLInputElement>("Daily cap");
    expect(cap.value).toBe("50");
    const check = await screen.findByRole<HTMLInputElement>("checkbox", {
      name: "Version check",
    });
    expect(check.checked).toBe(true);
  });

  it("opens the sub-tab the address names and reports a new choice", async () => {
    answer(() => respond(CONFIG));
    const onSectionChange = vi.fn();
    mountPanel({ section: InstanceSectionIds.ACCESS, onSectionChange });

    const operators = await findRow("Operators");
    expect(operators.textContent).toContain("101, 202");

    fireEvent.click(screen.getByRole("tab", { name: "Data" }));
    expect(onSectionChange).toHaveBeenCalledWith(InstanceSectionIds.DATA);
  });

  it("names a moved key's leftover line in the band only", async () => {
    answer(() => respond(CONFIG));
    mountPanel({ section: InstanceSectionIds.ACCESS });

    const people = await screen.findByRole("region", {
      name: "People who may sign in",
    });
    const band = screen.getByRole("region", { name: "Leftover settings" });
    expect(within(band).getByText("allowed.users").tagName).toBe("CODE");
    expect(people.textContent).not.toContain("allowed.users");
    expect(people.textContent).not.toContain("no longer read");
  });

  it("lists the keys set on the host last, and says how one changes", async () => {
    answer(() => respond(CONFIG));
    mountPanel({ section: InstanceSectionIds.ACCESS });

    const host = await screen.findByRole("region", { name: "Set on the host" });
    expect(within(host).getByRole("heading", { level: 2 }).textContent).toBe(
      "Set on the host",
    );
    expect(host.textContent).toContain(
      "Read at startup from mergebrief.config.yaml or the environment.",
    );
    const how = within(host).getByText("How changes take effect");
    expect(how.closest("details")?.open).toBe(false);
    fireEvent.click(how);
    expect(how.closest("details")?.open).toBe(true);
    expect(host.textContent).toContain("restart the API and worker");
    expect(host.textContent).toContain("recreate both containers");
    const table = within(host).getByRole("table", { name: "Set on the host" });
    const columns = within(table).getAllByRole("columnheader");
    expect(columns.map((column) => column.textContent)).toEqual([
      "Setting",
      "Value",
      "Source",
    ]);
    expect(
      within(table).getByRole("rowheader", { name: "Operators" }),
    ).toBeTruthy();
    expect(within(host).queryByRole("button")).toBeNull();
    expect(within(host).queryByRole("textbox")).toBeNull();
    expect(host.parentElement?.lastElementChild).toBe(host);
  });

  it("says the host passphrase is on, set by the environment", async () => {
    answer(() => respond(CONFIG));
    mountPanel({ section: InstanceSectionIds.ACCESS });

    const passphrase = await findRow("Host passphrase");
    expect(passphrase.textContent).toBe("Host passphraseOnEnvironment");
    expect(within(passphrase).queryByRole("button")).toBeNull();
    const operators = await findRow("Operators");
    expect(operators.nextElementSibling).toBe(passphrase);
  });

  it("names the variable that holds a credential and never a value", async () => {
    answer(() => respond(CONFIG));
    mountPanel({ section: InstanceSectionIds.CONNECTIONS });

    await waitFor(() => {
      const variable = screen.getByText("ANTHROPIC_API_KEY");
      const anthropic = variable.closest("li");
      expect(variable.tagName).toBe("CODE");
      expect(anthropic?.textContent).toContain(
        "If Anthropic is selected, the worker reads ANTHROPIC_API_KEY once at next startup.",
      );
      expect(anthropic?.textContent).toContain("Not connected");
    });
    expect(screen.queryByText("Not shown")).toBeNull();
  });

  it("says what a key with no value means", async () => {
    answer(() => respond(CONFIG));
    mountPanel({ section: InstanceSectionIds.GENERATION });

    const model = await screen.findByRole("textbox", { name: "Model" });
    expect(model.getAttribute("placeholder")).toBe("Provider's default");
    expect(
      screen.queryByText("Command", { selector: "th[scope=row]" }),
    ).toBeNull();
  });

  it("lists a list of ids on one line", async () => {
    answer(() => respond(CONFIG));
    mountPanel({ section: InstanceSectionIds.CONNECTIONS });

    const operators = await findRow("Operators");
    expect(within(operators).queryAllByRole("listitem")).toEqual([]);
    expect(operators.textContent).toContain("101, 202");
  });

  it("leaves the daily runs unread and nothing busy on another sub-tab", async () => {
    answer(() => respond(CONFIG));
    const { container } = mountPanel({ section: InstanceSectionIds.ACCESS });

    await findRow("Operators");
    await screen.findByText("cara");
    const requested = fetchMock.mock.calls.map(([input]) =>
      input instanceof Request ? input.url : input.toString(),
    );
    expect(requested.filter((url) => url.includes("/api/spend"))).toEqual([]);
    expect(container.querySelector("[aria-busy='true']")).toBeNull();
  });

  it("leaves the people unread until the Access sub-tab shows", async () => {
    answer(() => respond(CONFIG));
    mountPanel({ section: InstanceSectionIds.DATA });

    await screen.findByText("Audit history");
    const requested = fetchMock.mock.calls.map(([input]) =>
      input instanceof Request ? input.url : input.toString(),
    );
    expect(
      requested.filter((url) => url.includes("/api/instance-settings/allowed")),
    ).toEqual([]);
  });

  it("shows the rows' shapes while the config is read", () => {
    answer(() => new Promise(() => {}));
    mountPanel({ section: InstanceSectionIds.DATA });

    const panel = screen.getByRole("tabpanel");
    expect(
      within(panel)
        .getByText("Loading the instance's config")
        .closest("[aria-busy]"),
    ).toBeTruthy();
  });

  it("retries a failed read and hands focus to the rows that arrive", async () => {
    let fail = true;
    answer(() =>
      fail ? respond({ code: "internal-error" }, 500) : respond(CONFIG),
    );
    mountPanel({ section: InstanceSectionIds.DATA });

    const retry = await screen.findByRole("button", { name: "Try again" });
    fail = false;
    retry.focus();
    fireEvent.click(retry);

    const row = await screen.findByRole("button", {
      name: "Audit history Keep forever",
    });
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
    });
    expect(document.activeElement?.contains(row)).toBe(true);
  });

  it("says a retry that fails too, and nothing before one is asked", async () => {
    answer(() => respond({ code: "internal-error" }, 500));
    mountPanel({ section: InstanceSectionIds.DATA });
    const retry = await screen.findByRole("button", { name: "Try again" });
    const said = screen.getByRole("status");
    expect(said.textContent).toBe("");

    retry.focus();
    fireEvent.click(retry);

    await waitFor(() => {
      expect(said.textContent).toBe("The instance's config could not be read");
    });
    expect(document.activeElement).toBe(retry);
  });

  it("replaces the tab with the refusal when the viewer is no Operator", async () => {
    answer(() =>
      respond({ error: "operator only", code: "operator-only" }, 403),
    );
    mountPanel();

    expect(
      await screen.findByRole("heading", {
        name: "The instance's config is for operators",
      }),
    ).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("reads nothing while its tab is hidden", async () => {
    answer(() => respond(CONFIG));
    mountPanel({ active: false });

    await waitFor(() => {
      expect(screen.getAllByRole("tab")).toHaveLength(5);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

function countConnectionReads(): number {
  const urls = fetchMock.mock.calls.map(([input]) =>
    input instanceof Request ? input.url : input.toString(),
  );
  return urls.filter((url) => url.includes(CONNECTIONS_PATH)).length;
}

describe("the failing Connections badge", () => {
  it("counts a failing key on the Connections tab from Overview", async () => {
    answer(
      () => respond(CONFIG),
      () =>
        respond({
          connections: [
            makeConnectionEntry("anthropic", "failing"),
            makeConnectionEntry("openai", "active"),
          ],
        }),
    );
    mountPanel({ section: InstanceSectionIds.OVERVIEW });

    const tab = await screen.findByRole("tab", {
      name: "Connections, 1 failing",
    });
    expect(tab.getAttribute("aria-selected")).toBe("false");
    expect(tab.querySelector("[data-color]")?.getAttribute("data-color")).toBe(
      "negative",
    );
  });

  it("counts every failing provider on its own sub-tab", async () => {
    answer(
      () => respond(CONFIG),
      () =>
        respond({
          connections: [
            makeConnectionEntry("anthropic", "failing"),
            makeConnectionEntry("openrouter", "failing"),
            makeConnectionEntry("openai", "rejected"),
          ],
        }),
    );
    mountPanel({ section: InstanceSectionIds.CONNECTIONS });

    expect(
      await screen.findByRole("tab", { name: "Connections, 2 failing" }),
    ).toBeTruthy();
  });

  it("badges nothing while no key in use is failing", async () => {
    answer(
      () => respond(CONFIG),
      () =>
        respond({
          connections: [
            makeConnectionEntry("anthropic", "rejected"),
            makeConnectionEntry("openai", "pending"),
          ],
        }),
    );
    mountPanel();

    await waitFor(() => {
      expect(countConnectionReads()).toBe(1);
    });
    await screen.findByRole("checkbox", { name: "Version check" });
    expect(screen.getByRole("tab", { name: "Connections" })).toBeTruthy();
  });

  it("asks once for Connections the viewer may no longer read", async () => {
    answer(
      () => respond(CONFIG),
      () => respond({ error: "operator only", code: "operator-only" }, 403),
    );
    mountPanel();
    await waitFor(() => {
      expect(countConnectionReads()).toBe(1);
    });

    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await Promise.resolve();
    });

    expect(countConnectionReads()).toBe(1);
    expect(screen.getByRole("tab", { name: "Connections" })).toBeTruthy();
  });
});

describe("the leftover settings band", () => {
  it("stays away while no moved key's line is left in the file", async () => {
    answer(() => respond(CONFIG_WITHOUT_LEFTOVERS));
    mountPanel({ section: InstanceSectionIds.DATA });

    await screen.findByText("Audit history");
    expect(
      screen.queryByRole("region", { name: "Leftover settings" }),
    ).toBeNull();
  });

  it("counts one leftover line and says where to remove it", async () => {
    answer(() => respond(CONFIG));
    mountPanel({ section: InstanceSectionIds.DATA });

    const band = await screen.findByRole("region", {
      name: "Leftover settings",
    });
    expect(band.textContent).toContain("Remove 1 obsolete config line");
    expect(band.textContent).toContain(
      "Remove the listed keys from mergebrief.config.yaml. Their values were copied to the database and can be edited here.",
    );
    expect(within(band).getByText("mergebrief.config.yaml").tagName).toBe(
      "CODE",
    );
  });

  it("counts several leftover lines in the plural", async () => {
    answer(() => respond(CONFIG_WITH_TWO_LEFTOVERS));
    mountPanel();

    const band = await screen.findByRole("region", {
      name: "Leftover settings",
    });
    expect(band.textContent).toContain("Remove 2 obsolete config lines");
  });

  it("shows the lines behind a disclosure and hides them again", async () => {
    answer(() => respond(CONFIG_WITH_TWO_LEFTOVERS));
    mountPanel();
    const band = await screen.findByRole("region", {
      name: "Leftover settings",
    });
    const show = within(band).getByRole("button", { name: "Show details" });
    const lines = document.getElementById(
      show.getAttribute("aria-controls") ?? "",
    );
    expect(show.getAttribute("aria-expanded")).toBe("false");
    expect(lines?.hidden).toBe(true);
    expect(
      within(band)
        .getByText(/next minor release/)
        .closest("[hidden]"),
    ).toBeNull();
    expect(
      within(band).getByText("mergebrief.config.yaml").closest("[hidden]"),
    ).toBe(lines);

    fireEvent.click(show);

    expect(show.getAttribute("aria-expanded")).toBe("true");
    expect(show.textContent).toBe("Hide details");
    expect(lines?.hidden).toBe(false);
    const shown = within(band)
      .getAllByRole("listitem")
      .map((line) => [line.textContent, line.firstElementChild?.tagName]);
    expect(shown).toEqual([
      ["allowed.users", "CODE"],
      ["allowed.accounts", "CODE"],
    ]);

    fireEvent.click(within(band).getByRole("button", { name: "Hide details" }));

    expect(lines?.hidden).toBe(true);
  });

  it("counts a variable a Connection's key left in the environment", async () => {
    answer(() => respond(CONFIG_WITH_A_LEFTOVER_VARIABLE));
    mountPanel({ section: InstanceSectionIds.CONNECTIONS });

    const band = await screen.findByRole("region", {
      name: "Leftover settings",
    });
    expect(band.textContent).toContain(
      "1 environment variable is no longer read",
    );
    expect(band.textContent).toContain(
      "Remove the listed variables from the host environment. Manage keys and tokens in Connections.",
    );
    expect(band.textContent).not.toContain("will not start");
    fireEvent.click(within(band).getByRole("button", { name: "Show details" }));
    const named = within(band).getByRole("list", { name: "Environment" });
    expect(within(named).getByText("ACME_ANTHROPIC_KEY").tagName).toBe("CODE");
    expect(
      within(band).queryByRole("list", { name: "Config file" }),
    ).toBeNull();
  });

  it("counts lines and variables together, each in its own list", async () => {
    answer(() =>
      respond({
        ...CONFIG_WITH_A_LEFTOVER_VARIABLE,
        keys: [...CONFIG.keys, ...CONFIG_WITH_A_LEFTOVER_VARIABLE.keys],
      }),
    );
    mountPanel({ section: InstanceSectionIds.CONNECTIONS });

    const band = await screen.findByRole("region", {
      name: "Leftover settings",
    });
    expect(band.textContent).toContain("Remove 2 obsolete settings");
    expect(band.textContent).toContain(
      "Remove the listed lines from mergebrief.config.yaml and variables from the host environment. Manage the saved values here.",
    );
    fireEvent.click(within(band).getByRole("button", { name: "Show details" }));
    const lines = within(band).getByRole("list", { name: "Config file" });
    const variables = within(band).getByRole("list", { name: "Environment" });
    expect(lines.textContent).toBe("allowed.users");
    expect(variables.textContent).toBe("ACME_ANTHROPIC_KEY");
  });

  it("sits above the sub-tabs", async () => {
    answer(() => respond(CONFIG));
    mountPanel({ section: InstanceSectionIds.GENERATION });

    const band = await screen.findByRole("region", {
      name: "Leftover settings",
    });
    const tabs = screen.getByRole("tablist");
    const bandFirst =
      band.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(bandFirst).toBeTruthy();
  });
});
