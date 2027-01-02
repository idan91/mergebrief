// @vitest-environment jsdom
// The Connections list through the Instance panel that mounts it: the real
// read, the real writes and their dialogs over a stubbed server.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../types";
import {
  CONNECTIONS_PATH,
  countReads,
  mountInstance,
  refuse,
  stubSettingsServer,
  type StubConnection,
  type StubSettingsServer,
} from "../value-save/test-utils";

const KEY = "sk-ant-0123456789abcdef";
const OPERATOR_ID = "4012345";
const MINUTE_MS = 60_000;
let server: StubSettingsServer;

function makeConnection(
  overrides: Partial<StubConnection> = {},
): StubConnection {
  return {
    id: "1",
    type: "anthropic",
    host: "api.anthropic.com",
    state: "active",
    lastFour: "9c1d",
    setBy: OPERATOR_ID,
    setAt: "2026-12-01T09:00:00.000Z",
    ...overrides,
  };
}

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * MINUTE_MS).toISOString();
}

async function findRow(name: string): Promise<HTMLElement> {
  const label = await screen.findByText(name, { selector: "li span" });
  const row = label.closest("li");
  if (row === null) {
    throw new Error(`no row holds ${name}`);
  }
  return row;
}

/** The names of a group's rows, in the order it draws them. */
function listGroupRows(group: string): readonly (string | undefined)[] {
  const region = screen.getByRole("region", { name: group });
  const rows = [...region.querySelectorAll(":scope > ul > li")];
  return rows.map((row) => row.querySelector("p > span")?.textContent);
}

function listWrites(method: string): readonly string[] {
  return server.sent
    .filter((request) => request.method === method)
    .map((request) => request.path);
}

async function openForm(actionName: string): Promise<HTMLInputElement> {
  fireEvent.click(await screen.findByRole("button", { name: actionName }));
  return screen.findByLabelText<HTMLInputElement>(/^(Key|New key)$/u);
}

function typeKey(field: HTMLInputElement, text: string): void {
  fireEvent.change(field, { target: { value: text } });
}

function clickSave(): void {
  fireEvent.click(screen.getByRole("button", { name: "Save and check" }));
}

beforeEach(() => {
  server = stubSettingsServer();
  server.extraKeys = [
    {
      key: "provider",
      livesIn: "file",
      value: { type: "scalar", scalar: "anthropic" },
    },
    {
      key: "notion-token",
      livesIn: "file",
      value: { type: "variable", variable: "NOTION_TOKEN" },
    },
    { key: "jira-token", livesIn: "default" },
    {
      key: "url-fallback-token",
      livesIn: "environment",
      value: { type: "variable", variable: "MERGEBRIEF_URL_FALLBACK_TOKEN" },
    },
  ];
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the Connections list", () => {
  it("lists each service once, in three groups", async () => {
    server.connections = [makeConnection()];
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findRow("GitHub Issues");

    expect(listGroupRows("Model providers")).toEqual([
      "Anthropic",
      "OpenRouter",
      "OpenAI",
    ]);
    expect(listGroupRows("Ticket trackers")).toEqual([
      "Notion",
      "Jira",
      "GitHub Issues",
    ]);
    expect(listGroupRows("Pull requests added by URL")).toEqual(["GitHub"]);
    const anthropic = await findRow("Anthropic");
    expect(anthropic.textContent).toContain("used by the generator");
    expect(anthropic.textContent).toContain("Connected");
    expect(within(anthropic).getByRole("button").textContent).toBe("Replace");
    expect(
      screen.getByRole("button", { name: "Connect OpenRouter" }).textContent,
    ).toBe("Connect");
    const notion = await findRow("Notion");
    expect(
      within(notion).getByRole("button", { name: "Connect Notion" })
        .textContent,
    ).toBe("Connect");
    expect(within(notion).getByText("NOTION_TOKEN").tagName).toBe("CODE");
    expect(notion.textContent).toContain(
      "On next startup the worker reads NOTION_TOKEN once.",
    );
    const jira = await findRow("Jira");
    expect(jira.textContent).toContain("Not connected");
    expect(jira.textContent).toContain(
      "Connect to choose which Jira projects to read.",
    );
    const issues = await findRow("GitHub Issues");
    expect(issues.textContent).toContain("Off");
    expect(issues.textContent).toContain(
      "Uses the GitHub App installation. No separate token required.",
    );
    expect(within(issues).queryByRole("button", { name: /^Connect/u })).toBe(
      null,
    );
    const github = await findRow("GitHub");
    expect(within(github).getByRole("button").textContent).toBe("Connect");
    expect(github.textContent).toContain(
      "On next startup the worker reads MERGEBRIEF_URL_FALLBACK_TOKEN once.",
    );
    expect(github.textContent).not.toContain("On the host");
  });

  it("draws a row shape per service while the connections are read", async () => {
    const pending = new Promise<Response>(() => undefined);
    const fetchStub = vi.mocked(fetch);
    const answer = fetchStub.getMockImplementation();
    fetchStub.mockImplementation((input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      return url.endsWith(CONNECTIONS_PATH)
        ? pending
        : (answer?.(input, init) ?? pending);
    });
    mountInstance(InstanceSectionIds.CONNECTIONS);

    await screen.findByText("Loading connections");
    const shapes = [
      "Model providers",
      "Ticket trackers",
      "Pull requests added by URL",
    ].map(
      (group) =>
        screen
          .getByRole("region", { name: group })
          .querySelector("[aria-busy='true'] > [aria-hidden='true']")?.children
          .length,
    );
    expect(shapes).toEqual([3, 3, 1]);
    expect(screen.getByRole("heading", { name: "Connections" })).toBeTruthy();
  });

  it("offers a retry in place of a list it could not read", async () => {
    server.connectionsFail = true;
    server.linkHosts = ["jira.acme.example"];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    await screen.findByRole("heading", {
      name: "The connections could not be read",
    });
    expect(screen.queryByRole("region", { name: "Model providers" })).toBe(
      null,
    );
    expect((await findRow("Jira")).textContent).not.toContain("onnected");
    fireEvent.click(
      await screen.findByRole("button", { name: "Edit Jira link hosts" }),
    );
    expect(
      (
        await screen.findByRole<HTMLInputElement>("textbox", {
          name: "Link host 1",
        })
      ).value,
    ).toBe("jira.acme.example");
    server.connectionsFail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await findRow("Anthropic");
  });

  it("opens one form at a time and puts focus in its key field", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const field = await openForm("Connect Anthropic");
    const anthropic = screen.getByRole("button", { name: "Connect Anthropic" });
    expect(document.activeElement).toBe(field);
    expect(anthropic.getAttribute("aria-expanded")).toBe("true");
    expect(field.type).toBe("password");
    expect(field.getAttribute("autocomplete")).toBe("off");
    await openForm("Connect OpenAI");
    expect(anthropic.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getAllByRole("form")).toHaveLength(1);
  });

  it("refuses a malformed key under the field without sending it", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const field = await openForm("Connect Anthropic");
    typeKey(field, "sk ant short");
    clickSave();

    const alert = await screen.findByText(
      "A key is 16 to 512 characters, with no spaces or line breaks.",
    );
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field.getAttribute("aria-describedby")).toContain(alert.id);
    expect(listWrites("PUT")).toEqual([]);
  });

  it("says a malformed key's refusal again when it repeats", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const field = await openForm("Connect Anthropic");
    typeKey(field, "sk ant short");
    fireEvent.submit(field);
    const alert = await screen.findByText(
      "A key is 16 to 512 characters, with no spaces or line breaks.",
    );
    const said: string[] = [];
    new MutationObserver(() => {
      said.push(alert.textContent ?? "");
    }).observe(alert, { childList: true, characterData: true, subtree: true });

    typeKey(field, "sk ant other");
    fireEvent.submit(field);

    await waitFor(() => {
      expect(said).toEqual([
        "",
        "A key is 16 to 512 characters, with no spaces or line breaks.",
      ]);
    });
    expect(document.activeElement).toBe(field);
  });

  it("saves a key, closes the form and says the check started", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const field = await openForm("Connect Anthropic");
    typeKey(field, `  ${KEY}  `);
    clickSave();

    await screen.findByText("Key saved. Checking it with Anthropic.");
    const sent = server.sent.find((request) => request.method === "PUT");
    expect(sent?.path).toBe(`${CONNECTIONS_PATH}/anthropic`);
    expect(sent?.body).toEqual({ secret: KEY });
    expect(screen.queryByRole("form")).toBeNull();
    const action = screen.getByRole("button", {
      name: "Replace the Anthropic key",
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(action);
    });
    expect((await findRow("Anthropic")).textContent).toContain("Checking");
  });

  it("asks for the host passphrase before a save on a guarded instance", async () => {
    server.passphraseOn = true;
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const field = await openForm("Connect Anthropic");
    typeKey(field, KEY);
    clickSave();

    const dialog = await screen.findByRole("dialog", {
      name: "Enter the host passphrase to save",
    });
    expect(dialog.textContent).toContain("Connect Anthropic");
    expect(dialog.textContent).not.toContain(KEY);
    fireEvent.change(within(dialog).getByLabelText("Host passphrase"), {
      target: { value: "open sesame" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Key saved. Checking it with Anthropic.");
    const sent = server.sent.find((request) => request.method === "PUT");
    expect(sent?.passphrase).toBeDefined();
  });

  it("keeps the form open with a key the server refused", async () => {
    server.connectionSave = () => refuse("connection-secret-invalid", 400);
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const field = await openForm("Connect Anthropic");
    typeKey(field, KEY);
    clickSave();

    await screen.findByText(
      "A key is 16 to 512 characters, with no spaces or line breaks.",
    );
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("form")).toBeTruthy();
  });

  it("says the instance cannot store keys until the host sets one", async () => {
    server.connectionSave = () => refuse("settings-key-unavailable", 500);
    mountInstance(InstanceSectionIds.CONNECTIONS);

    typeKey(await openForm("Connect Anthropic"), KEY);
    clickSave();

    await screen.findByText(
      "This instance cannot store keys until its settings key is set on the host.",
    );
    expect(screen.getByRole("form")).toBeTruthy();
  });

  it("holds every row's action while a Connection save is out", async () => {
    let answer: ((response: Response) => void) | undefined;
    server.connectionSave = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    mountInstance(InstanceSectionIds.CONNECTIONS);
    typeKey(await openForm("Connect Anthropic"), KEY);
    clickSave();
    await waitFor(() => {
      expect(listWrites("PUT")).toHaveLength(1);
    });
    const other = screen.getByRole("button", { name: "Connect OpenAI" });

    fireEvent.click(other);

    expect(other.getAttribute("aria-disabled")).toBe("true");
    expect(other.getAttribute("aria-expanded")).toBe("false");
    answer?.(refuse("settings-key-unavailable", 500));
    const problem = await screen.findByText(
      "This instance cannot store keys until its settings key is set on the host.",
    );
    expect(problem.getAttribute("role")).toBe("alert");
    expect(other.getAttribute("aria-disabled")).toBe(null);
  });

  it("keeps the form open while its save is out, so a refusal lands in it", async () => {
    let answer: ((response: Response) => void) | undefined;
    server.connectionSave = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    mountInstance(InstanceSectionIds.CONNECTIONS);
    typeKey(await openForm("Connect Anthropic"), KEY);
    clickSave();
    await waitFor(() => {
      expect(listWrites("PUT")).toHaveLength(1);
    });
    const cancel = screen.getByRole("button", { name: "Cancel" });
    const action = screen.getByRole("button", { name: "Connect Anthropic" });

    fireEvent.click(cancel);
    fireEvent.click(action);

    expect(cancel.getAttribute("aria-disabled")).toBe("true");
    expect(action.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("form")).toBeTruthy();
    answer?.(refuse("settings-key-unavailable", 500));
    const problem = await screen.findByText(
      "This instance cannot store keys until its settings key is set on the host.",
    );
    expect(problem.getAttribute("role")).toBe("alert");
    expect(cancel.getAttribute("aria-disabled")).toBe(null);
  });

  it("says a save the server could not read was not saved", async () => {
    server.connectionSave = () => refuse("invalid-request", 400);
    mountInstance(InstanceSectionIds.CONNECTIONS);

    typeKey(await openForm("Connect Anthropic"), KEY);
    clickSave();

    const problem = await screen.findByText(
      "The server could not read this save, so the key was not saved. Reload the page and try again.",
    );
    expect(problem.getAttribute("role")).toBe("alert");
    expect(screen.getByRole("form")).toBeTruthy();
  });

  it("cannot say whether a save it never heard back from landed", async () => {
    server.connectionSave = () => Promise.reject(new TypeError("offline"));
    mountInstance(InstanceSectionIds.CONNECTIONS);

    typeKey(await openForm("Connect Anthropic"), KEY);
    clickSave();

    const problem = await screen.findByText(
      "The key may or may not have been saved. The row above shows what the instance holds.",
    );
    expect(problem.getAttribute("role")).toBe("alert");
    expect(screen.getByRole("form")).toBeTruthy();
  });

  it("drops the typed key on Cancel and hands focus back to the row", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    typeKey(await openForm("Connect Anthropic"), KEY);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    const action = screen.getByRole("button", { name: "Connect Anthropic" });
    expect(document.activeElement).toBe(action);
    const field = await openForm("Connect Anthropic");
    expect(field.value).toBe("");
  });

  it("leads the form with the provider's refusal of the key in use", async () => {
    server.connections = [
      makeConnection({
        state: "failing",
        lastCheckAt: minutesAgo(9),
        lastCheckError: "invalid x-api-key",
      }),
    ];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const anthropic = await findRow("Anthropic");
    expect(anthropic.textContent).toContain("Failing");
    await openForm("Replace the Anthropic key");
    const form = screen.getByRole("form");
    expect(form.textContent).toContain(
      "Anthropic refused this key 9 minutes ago",
    );
    expect(within(form).getByLabelText("New key")).toBeTruthy();
    expect(form.textContent).toContain(
      "It is checked before it replaces the one in use.",
    );
  });

  it("removes a key after asking once more and says it is gone", async () => {
    server.connections = [makeConnection()];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    await openForm("Replace the Anthropic key");
    fireEvent.click(screen.getByRole("button", { name: "Remove connection" }));

    const keep = screen.getByRole("button", { name: "Keep" });
    expect(document.activeElement).toBe(keep);
    expect(screen.getByRole("form").textContent).toContain(
      "The generator uses it, so runs fail until a new key is saved.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    await screen.findByText("The Anthropic key is removed.");
    expect(listWrites("DELETE")).toEqual([`${CONNECTIONS_PATH}/anthropic`]);
    expect((await findRow("Anthropic")).textContent).toContain("Not connected");
  });

  it("keeps the key on Keep and hands focus back to Remove", async () => {
    server.connections = [makeConnection()];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    await openForm("Replace the Anthropic key");
    fireEvent.click(screen.getByRole("button", { name: "Remove connection" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));

    const remove = screen.getByRole("button", { name: "Remove connection" });
    expect(document.activeElement).toBe(remove);
    expect(listWrites("DELETE")).toEqual([]);
  });

  it("saves nothing on Enter while it asks about the removal", async () => {
    server.connections = [makeConnection()];
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const field = await openForm("Replace the Anthropic key");
    typeKey(field, KEY);
    fireEvent.click(screen.getByRole("button", { name: "Remove connection" }));

    fireEvent.submit(screen.getByRole("form"));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(listWrites("PUT")).toEqual([]);
    expect(screen.getByRole("button", { name: "Keep" })).toBeTruthy();
  });

  it("says a removal that found nothing was already removed", async () => {
    server.connections = [makeConnection()];
    server.connectionRemove = () => refuse("not-found", 404);
    mountInstance(InstanceSectionIds.CONNECTIONS);

    await openForm("Replace the Anthropic key");
    const readsBefore = countReads(server, CONNECTIONS_PATH);
    fireEvent.click(screen.getByRole("button", { name: "Remove connection" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    await screen.findByText("The Anthropic key was already removed.");
    await waitFor(() => {
      expect(countReads(server, CONNECTIONS_PATH)).toBeGreaterThan(readsBefore);
    });
    expect(screen.queryByRole("form")).toBeNull();
    expect(listWrites("DELETE")).toHaveLength(1);
  });

  it("says once that a waiting key's check passed", async () => {
    server.connections = [makeConnection({ id: "7", state: "pending" })];
    const panel = mountInstance(InstanceSectionIds.CONNECTIONS);
    expect((await findRow("Anthropic")).textContent).toContain("Checking");

    server.connections = [makeConnection({ id: "7" })];
    await panel.rereadConnections();

    await screen.findByText("The Anthropic key is connected.");
    await panel.rereadConnections();
    expect(screen.getAllByText("The Anthropic key is connected.")).toHaveLength(
      1,
    );
  });

  it("says a waiting key's check failed", async () => {
    server.connections = [makeConnection({ id: "7", state: "pending" })];
    const panel = mountInstance(InstanceSectionIds.CONNECTIONS);
    await findRow("Anthropic");

    server.connections = [
      makeConnection({ id: "7", state: "rejected", lastFour: "" }),
    ];
    await panel.rereadConnections();

    await screen.findByText("Anthropic refused the key.");
    expect((await findRow("Anthropic")).textContent).toContain("Key refused");
  });
});

describe("the URL fallback token's Connection", () => {
  const TOKEN = "github_pat_0123456789abcdefGHUB";

  function makeGitHub(overrides: Partial<StubConnection> = {}): StubConnection {
    return makeConnection({
      id: "7",
      type: "github",
      host: "https://api.github.com",
      lastFour: "GHUB",
      ...overrides,
    });
  }

  /** Opens a service's token form; a managed tracker service's Replace sits in the region its Manage opens. */
  async function openTokenForm(actionName: string): Promise<HTMLInputElement> {
    await findRow("GitHub Issues");
    const service = /^Replace the (Notion|Jira) token$/u.exec(actionName)?.[1];
    const manage =
      service === undefined
        ? null
        : screen.queryByRole("button", { name: `Manage ${service}` });
    if (manage !== null && manage.getAttribute("aria-expanded") !== "true") {
      fireEvent.click(manage);
    }
    fireEvent.click(await screen.findByRole("button", { name: actionName }));
    return screen.findByLabelText<HTMLInputElement>(/^(Token|New token)$/u);
  }

  it("keeps Save in view and off until a token is typed", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    await openTokenForm("Connect GitHub");

    const save = screen.getByRole("button", { name: "Save and check" });
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("form").textContent).toContain(
      "It serves only the account that owns it",
    );
  });

  it("saves the token and says the check started with GitHub", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    typeKey(await openTokenForm("Connect GitHub"), TOKEN);
    clickSave();

    await screen.findByText("Token saved. Checking it with GitHub.");
    const sent = server.sent.find((request) => request.method === "PUT");
    expect(sent?.path).toBe(`${CONNECTIONS_PATH}/github`);
    expect(sent?.body).toEqual({ secret: TOKEN });
  });

  it("says a waiting token is being checked with GitHub", async () => {
    server.connections = [makeGitHub({ state: "pending" })];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const github = await findRow("GitHub");
    expect(github.textContent).toContain("Checking");
    expect(github.textContent).toContain("Checking the token with GitHub.");
  });

  it("says a token GitHub refused at its last check is failing", async () => {
    server.connections = [
      makeGitHub({
        state: "failing",
        lastCheckError:
          "GitHub refused the token (unauthorized): save a token GitHub accepts",
      }),
    ];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const github = await findRow("GitHub");
    expect(github.textContent).toContain("Failing");
    expect(
      within(github).getByRole("button", { name: "Replace the GitHub token" }),
    ).toBeTruthy();
  });

  it("says a new token GitHub refused is a refused token", async () => {
    server.connections = [makeGitHub({ state: "rejected", lastFour: "" })];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const github = await findRow("GitHub");
    expect(github.textContent).toContain("Token refused");
    expect(github.textContent).toContain("GitHub refused this token.");
  });
});

describe("a Notion or Jira Connection", () => {
  const TOKEN = "ntn_0123456789abcdefghij";

  /** Opens a service's token form; a managed tracker service's Replace sits in the region its Manage opens. */
  async function openTokenForm(actionName: string): Promise<HTMLInputElement> {
    await findRow("GitHub Issues");
    const service = /^Replace the (Notion|Jira) token$/u.exec(actionName)?.[1];
    const manage =
      service === undefined
        ? null
        : screen.queryByRole("button", { name: `Manage ${service}` });
    if (manage !== null && manage.getAttribute("aria-expanded") !== "true") {
      fireEvent.click(manage);
    }
    fireEvent.click(await screen.findByRole("button", { name: actionName }));
    return screen.findByLabelText<HTMLInputElement>(/^(Token|New token)$/u);
  }

  function makeJira(overrides: Partial<StubConnection> = {}): StubConnection {
    return makeConnection({
      id: "9",
      type: "jira",
      host: "https://acme.atlassian.net",
      site: "acme",
      ...overrides,
    });
  }

  function fillJira(email: string, site: string): void {
    fireEvent.change(screen.getByLabelText("Account email"), {
      target: { value: email },
    });
    fireEvent.change(screen.getByLabelText("Site"), {
      target: { value: site },
    });
  }

  it("saves a Notion token and says the check started in its own words", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const field = await openTokenForm("Connect Notion");
    expect(field.type).toBe("password");
    typeKey(field, TOKEN);
    clickSave();

    await screen.findByText("Token saved. Checking it with Notion.");
    const sent = server.sent.find((request) => request.method === "PUT");
    expect(sent?.path).toBe(`${CONNECTIONS_PATH}/notion`);
    expect(sent?.body).toEqual({ secret: TOKEN });
    expect(
      screen.getByRole("button", { name: "Replace the Notion token" }),
    ).toBeTruthy();
  });

  it("sends the Jira account email and site label with the token", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const field = await openTokenForm("Connect Jira");
    expect(screen.getByRole("form").textContent).toContain(".atlassian.net");
    fillJira(" ops@acme.example ", " Acme ");
    typeKey(field, TOKEN);
    clickSave();

    await screen.findByText("Token saved. Checking it with Jira.");
    const sent = server.sent.find((request) => request.method === "PUT");
    expect(sent?.path).toBe(`${CONNECTIONS_PATH}/jira`);
    expect(sent?.body).toEqual({
      secret: TOKEN,
      email: "ops@acme.example",
      site: "acme",
    });
  });

  it("refuses a Jira site that is more than one name, sending nothing", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    typeKey(await openTokenForm("Connect Jira"), TOKEN);
    fillJira("ops@acme.example", "acme.atlassian.net");
    clickSave();

    const site = screen.getByLabelText("Site");
    const alert = await screen.findByText(
      "Enter the Jira site as the one name before .atlassian.net, such as acme.",
    );
    expect(site.getAttribute("aria-invalid")).toBe("true");
    expect(site.getAttribute("aria-describedby")).toContain(alert.id);
    expect(document.activeElement).toBe(site);
    expect(listWrites("PUT")).toEqual([]);
  });

  it("refuses an account email with no @ under its field", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    typeKey(await openTokenForm("Connect Jira"), TOKEN);
    fillJira("ops.acme.example", "acme");
    clickSave();

    await screen.findByText(
      "Enter the email of the Atlassian account that owns the token.",
    );
    const email = screen.getByLabelText("Account email");
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(listWrites("PUT")).toEqual([]);
  });

  it("puts the server's refusal of the site under the site field", async () => {
    server.connectionSave = () => refuse("connection-site-invalid", 400);
    mountInstance(InstanceSectionIds.CONNECTIONS);

    typeKey(await openTokenForm("Connect Jira"), TOKEN);
    fillJira("ops@acme.example", "acme");
    clickSave();

    await screen.findByText(
      "Enter the Jira site as the one name before .atlassian.net, such as acme.",
    );
    expect(screen.getByLabelText("Site").getAttribute("aria-invalid")).toBe(
      "true",
    );
    expect(screen.getByRole("form")).toBeTruthy();
  });

  it("names a Jira row's site and fills it in on Replace, never the email", async () => {
    server.connections = [makeJira()];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    expect((await findRow("Jira")).textContent).toContain("acme.atlassian.net");
    await openTokenForm("Replace the Jira token");
    expect(screen.getByLabelText<HTMLInputElement>("Site").value).toBe("acme");
    expect(screen.getByLabelText<HTMLInputElement>("Account email").value).toBe(
      "",
    );
  });

  it("hands focus to Connect when a managed token is removed", async () => {
    server.connections = [
      makeConnection({ type: "notion", host: "https://api.notion.com" }),
    ];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    await openTokenForm("Replace the Notion token");
    fireEvent.click(screen.getByRole("button", { name: "Remove connection" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    await screen.findByText("The Notion token is removed.");
    const connect = await screen.findByRole("button", {
      name: "Connect Notion",
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(connect);
    });
  });

  it("keeps a typed token when the token in use starts failing", async () => {
    const notion = makeConnection({
      type: "notion",
      host: "https://api.notion.com",
    });
    server.connections = [notion];
    const panel = mountInstance(InstanceSectionIds.CONNECTIONS);

    const field = await openTokenForm("Replace the Notion token");
    typeKey(field, TOKEN);
    server.connections = [
      { ...notion, state: "failing", lastCheckAt: minutesAgo(1) },
    ];
    await panel.rereadConnections();

    await screen.findAllByText(/^Notion refused this token/u);
    expect(
      screen.getByLabelText<HTMLInputElement>(/^(Token|New token)$/u).value,
    ).toBe(TOKEN);
  });

  it("says a refused Notion token is a token", async () => {
    server.connections = [
      makeConnection({
        type: "notion",
        host: "https://api.notion.com",
        state: "rejected",
        lastFour: "",
      }),
    ];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const notion = await findRow("Notion");
    expect(notion.textContent).toContain("Token refused");
    expect(notion.textContent).toContain("Notion refused this token.");
  });
});
