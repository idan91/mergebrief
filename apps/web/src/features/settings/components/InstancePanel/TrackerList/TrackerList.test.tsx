// @vitest-environment jsdom
// The trackers through the Instance panel that mounts them: the real config
// read and save over a stubbed server, with the trackers routes stubbed here.
import { focusManager } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { SETTINGS_PASSPHRASE_HEADER } from "contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { shouldPromptOnLeave } from "@web/hooks/useUnsavedComposerGuard";
import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../types";
import {
  mountInstance,
  refuse,
  stubSettingsServer,
  type SentRequest,
  type StubSettingsServer,
} from "../value-save/test-utils";

const TRACKERS_PATH = "/api/instance-settings/trackers";
const NOTION_ID = "1a2b3c4d5e6f40718293a4b5c6d7e8f9";

interface StubEntry {
  id: string;
  tracker: Record<string, unknown>;
}

interface StubTrackers {
  revision: number;
  entries: StubEntry[];
  siblingRepos: boolean;
  /** What the next add or change answers; absent stores it. */
  save?: (() => Response | Promise<Response>) | undefined;
  /** What a removal answers; absent removes the entry. */
  remove?: (() => Response) | undefined;
  /** What a read answers; absent lists the entries. */
  read?: (() => Response | Promise<Response>) | undefined;
  readonly sent: SentRequest[];
}

let server: StubSettingsServer;
let trackers: StubTrackers;

function readBody(request: SentRequest): StubEntry["tracker"] {
  const body = request.body;
  const held = typeof body === "object" && body !== null && "tracker" in body;
  const tracker: unknown = held ? body.tracker : undefined;
  return typeof tracker === "object" && tracker !== null ? { ...tracker } : {};
}

function answerTrackers(request: SentRequest): Response | Promise<Response> {
  trackers.sent.push(request);
  const entryId = request.path.slice(TRACKERS_PATH.length + 1);
  if (request.method === "GET" && trackers.read !== undefined) {
    return trackers.read();
  }
  if (request.method === "GET") {
    return Response.json({
      revision: String(trackers.revision),
      entries: trackers.entries,
      siblingRepos: trackers.siblingRepos,
    });
  }
  if (request.method === "DELETE" && trackers.remove !== undefined) {
    return trackers.remove();
  }
  if (request.method === "DELETE") {
    trackers.entries = trackers.entries.filter((entry) => entry.id !== entryId);
    trackers.revision += 1;
    return Response.json({ revision: String(trackers.revision) });
  }
  if (trackers.save !== undefined) {
    return trackers.save();
  }
  trackers.revision += 1;
  const entry = {
    id: String(trackers.revision * 10),
    tracker: readBody(request),
  };
  const kept = trackers.entries.filter((stored) => stored.id !== entryId);
  trackers.entries = [...kept, entry];
  const status = request.method === "POST" ? 201 : 200;
  return Response.json(
    { revision: String(trackers.revision), entry },
    { status },
  );
}

/** Routes the trackers paths here and everything else to the settings stub. */
function stubTrackerRoutes(): void {
  const settingsFetch = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>((input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      const [path = "", search = ""] = url.split("?");
      if (!path.startsWith(TRACKERS_PATH)) {
        return settingsFetch(input, init);
      }
      const request: SentRequest = {
        method: init?.method ?? "GET",
        path,
        search,
        body:
          typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
        passphrase:
          new Headers(init?.headers).get(SETTINGS_PASSPHRASE_HEADER) ??
          undefined,
      };
      return Promise.resolve(answerTrackers(request));
    }),
  );
}

function listWrites(method: string): readonly SentRequest[] {
  return trackers.sent.filter((request) => request.method === method);
}

/** The ticket trackers group, once both reads have landed and its service rows are drawn. */
async function findTrackers(): Promise<HTMLElement> {
  const region = await screen.findByRole("region", { name: "Ticket trackers" });
  await within(region).findByText("GitHub Issues");
  return region;
}

/** A tracker service's row, with the lines under it. */
async function findRow(name: string): Promise<HTMLElement> {
  const region = await findTrackers();
  const row = within(region).getByText(name, { selector: "li span" });
  const item = row.closest("li");
  if (item === null) {
    throw new Error(`no tracker service is named ${name}`);
  }
  return item;
}

/** Opens a new board's form from the Notion row, the one kind the fixture leaves free. */
function startNotionAdd(): void {
  fireEvent.click(screen.getByRole("button", { name: "Add board" }));
}

function typeInto(name: string, text: string): void {
  fireEvent.change(screen.getByRole("textbox", { name }), {
    target: { value: text },
  });
}

function clickSave(): void {
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}

beforeEach(() => {
  server = stubSettingsServer();
  server.extraKeys = [
    { key: "trackers", livesIn: "database" },
    {
      key: "sibling-repos",
      livesIn: "file",
      value: { type: "scalar", scalar: true },
    },
  ];
  server.connections = [
    {
      id: "71",
      type: "notion",
      host: "https://api.notion.com",
      state: "active",
      lastFour: "abcd",
      setAt: "2026-12-01T10:00:00.000Z",
    },
  ];
  trackers = {
    revision: 7,
    entries: [
      { id: "31", tracker: { kind: "github", issuesRepo: "acme/tickets" } },
      { id: "32", tracker: { kind: "jira", projectKeys: ["WEB", "OPS"] } },
    ],
    siblingRepos: true,
    sent: [],
  };
  stubTrackerRoutes();
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  focusManager.setFocused(undefined);
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the trackers on Connections", () => {
  it("lists each stored tracker under its service's row", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const github = await findRow("GitHub Issues");
    expect(github.textContent).toContain("acme/tickets");
    expect(github.querySelector("[aria-hidden='true'] svg")).not.toBeNull();
    expect((await findRow("Jira")).textContent).toContain("WEB, OPS");
  });

  it("names each service once, with its token state and its boards", async () => {
    trackers.entries = [
      ...trackers.entries,
      {
        id: "33",
        tracker: { kind: "notion", keyPrefix: "ACME", databaseId: NOTION_ID },
      },
    ];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const region = await findTrackers();
    const notion = await findRow("Notion");
    const jira = await findRow("Jira");
    const github = await findRow("GitHub Issues");

    expect(within(region).queryByRole("heading", { name: "Trackers" })).toBe(
      null,
    );
    expect(notion.textContent).toContain("Connected");
    expect(notion.textContent).toContain(`Database ${NOTION_ID}`);
    expect(
      within(notion).getByRole("button", { name: "Edit Notion ACME" }),
    ).toBeTruthy();
    expect(jira.textContent).toContain("Not connected");
    expect(github.textContent).toContain("No token needed");
    expect(github.textContent).not.toContain("onnected");
  });

  it("leaves siblingRepos to the keys set on the host, with no control", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const list = await findTrackers();
    const host = screen.getByRole("region", { name: "Set on the host" });

    expect(
      within(list).queryByText("Issues in sibling repositories"),
    ).toBeNull();
    const label = within(host).getByText("Issues in sibling repositories");
    const row = label.closest("div");
    expect(row?.textContent).toContain("Config file");
    expect(row?.querySelector("button, input")).toBeNull();
  });

  it("holds Save in view and off until the new tracker is typed", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findTrackers();
    startNotionAdd();

    const save = screen.getByRole("button", { name: "Save" });
    expect(save.getAttribute("aria-disabled")).toBe("true");
    typeInto("Key prefix", "ACME");
    expect(save.getAttribute("aria-disabled")).toBe("true");
    typeInto("Database ID", NOTION_ID);
    expect(save.getAttribute("aria-disabled")).toBeNull();
  });

  it("closes the add form from Cancel before anything is typed", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findTrackers();
    startNotionAdd();
    expect(
      screen.getByRole("form", { name: "New Notion tracker" }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("form", { name: "New Notion tracker" })).toBe(
      null,
    );
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Add board" }),
    );
  });

  it("returns to a row's Edit when its form is cancelled", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const row = await findRow("Jira");
    const edit = within(row).getByRole("button", { name: "Edit Jira" });
    fireEvent.click(edit);
    typeInto("Project keys", "WEB, PAY");

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("textbox", { name: "Project keys" })).toBe(null);
    expect(document.activeElement).toBe(edit);
  });

  it("adds a Notion tracker with the read's revision and lists it", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findTrackers();
    startNotionAdd();
    typeInto("Key prefix", "ACME");
    typeInto("Database ID", NOTION_ID);

    clickSave();

    await screen.findByText("Notion ACME tracker added.");
    expect(listWrites("POST").map((sent) => sent.body)).toEqual([
      {
        tracker: { kind: "notion", keyPrefix: "ACME", databaseId: NOTION_ID },
        readRevision: "7",
      },
    ]);
    expect((await findRow("ACME")).textContent).toContain(NOTION_ID);
  });

  it("asks for the host passphrase before an add on a guarded instance", async () => {
    server.passphraseOn = true;
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findTrackers();
    startNotionAdd();
    typeInto("Key prefix", "ACME");
    typeInto("Database ID", NOTION_ID);
    clickSave();

    const dialog = await screen.findByRole("dialog", {
      name: "Enter the host passphrase to save",
    });
    fireEvent.change(within(dialog).getByLabelText("Host passphrase"), {
      target: { value: "open sesame" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await screen.findByText("Notion ACME tracker added.");
    expect(listWrites("POST")[0]?.passphrase).toBeDefined();
  });

  it("refuses a malformed key prefix on the page, sending nothing", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findTrackers();
    startNotionAdd();
    typeInto("Key prefix", "1-ACME");
    typeInto("Database ID", NOTION_ID);

    const prefix = screen.getByRole("textbox", { name: "Key prefix" });
    expect(prefix.getAttribute("aria-invalid")).toBe("true");
    clickSave();
    expect(listWrites("POST")).toEqual([]);
  });

  it("refuses a prefix a Jira project uses on the page, sending nothing", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findTrackers();
    startNotionAdd();
    typeInto("Key prefix", "web");
    typeInto("Database ID", NOTION_ID);

    clickSave();

    const line = await screen.findByText(
      "The tracker was not saved: a list holds one GitHub and one Jira tracker, at most 8 trackers, and each key prefix once.",
    );
    expect(line.getAttribute("role")).toBe("alert");
    expect(listWrites("POST")).toEqual([]);
  });

  it("opens the new board's form under the Notion row, titled by kind", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const notion = await findRow("Notion");

    startNotionAdd();

    const form = within(notion).getByRole("form", {
      name: "New Notion tracker",
    });
    expect(within(form).getByText("New Notion tracker")).toBeTruthy();
    expect(within(form).queryByRole("radio")).toBe(null);
  });

  it("offers no second GitHub or Jira tracker", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findTrackers();

    expect(screen.queryByRole("button", { name: "Add projects" })).toBe(null);
    expect(screen.queryByRole("button", { name: "Read issues" })).toBe(null);
    expect(screen.getByRole("button", { name: "Add board" })).toBeTruthy();
  });

  it("offers a service's first tracker from its own row", async () => {
    trackers.entries = [];
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const jira = await findRow("Jira");
    const github = await findRow("GitHub Issues");

    expect(jira.textContent).toContain("No projects added");
    expect(github.textContent).toContain("Issues are not read");
    fireEvent.click(within(jira).getByRole("button", { name: "Add projects" }));

    expect(
      within(jira).getByRole("form", { name: "New Jira tracker" }),
    ).toBeTruthy();
    expect(
      within(github).getByRole("button", { name: "Read issues" }),
    ).toBeTruthy();
  });

  it("changes a Jira tracker's projects under the entry's id", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const row = await findRow("Jira");
    fireEvent.click(within(row).getByRole("button", { name: "Edit Jira" }));
    typeInto("Project keys", "WEB, OPS, PAY");

    clickSave();

    await screen.findByText("Jira tracker saved.");
    const [sent] = listWrites("PUT");
    expect(sent?.path).toBe(`${TRACKERS_PATH}/32`);
    expect(sent?.body).toEqual({
      tracker: { kind: "jira", projectKeys: ["WEB", "OPS", "PAY"] },
      readRevision: "7",
    });
    const saved = await findRow("Jira");
    expect(saved.textContent).toContain("PAY");
    await waitFor(() => {
      expect(document.activeElement).toBe(
        within(saved).getByRole("button", { name: "Edit Jira" }),
      );
    });
  });

  it("says the same outcome again when a save repeats it", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const row = await findRow("Jira");
    fireEvent.click(within(row).getByRole("button", { name: "Edit Jira" }));
    typeInto("Project keys", "WEB, OPS, PAY");
    clickSave();
    const line = await screen.findByText("Jira tracker saved.");
    const said: string[] = [];
    new MutationObserver(() => {
      said.push(line.textContent ?? "");
    }).observe(line, { childList: true, characterData: true, subtree: true });
    const edit = await within(row).findByRole("button", { name: "Edit Jira" });

    fireEvent.click(edit);
    typeInto("Project keys", "WEB");
    clickSave();

    await waitFor(() => {
      expect(said).toEqual(["", "Jira tracker saved."]);
    });
    expect(line.getAttribute("role")).toBe("status");
  });

  it("removes a tracker with the read's revision and no passphrase", async () => {
    server.passphraseOn = true;
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const row = await findRow("GitHub Issues");

    fireEvent.click(
      within(row).getByRole("button", { name: "Remove GitHub Issues" }),
    );

    await screen.findByText("GitHub Issues tracker removed.");
    const [sent] = listWrites("DELETE");
    expect(sent?.path).toBe(`${TRACKERS_PATH}/31`);
    expect(sent?.search).toBe("readRevision=7");
    expect(sent?.passphrase).toBeUndefined();
    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Read issues" }),
      );
    });
  });

  it("says at the list why a removal was refused, and keeps the tracker", async () => {
    trackers.remove = () => refuse("setting-changed-since-read", 409);
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const github = await findRow("GitHub Issues");
    const remove = within(github).getByRole("button", {
      name: "Remove GitHub Issues",
    });

    fireEvent.click(remove);

    const line = await screen.findByText(
      "The trackers changed since this page read them. Nothing was saved. The list now shows what is stored.",
    );
    expect(line.getAttribute("role")).toBe("alert");
    expect(listWrites("DELETE")).toHaveLength(1);
    expect(github.textContent).toContain("acme/tickets");
    expect(screen.queryByText("GitHub Issues tracker removed.")).toBe(null);
  });

  it("says a tracker another save already added is on the list", async () => {
    trackers.save = () => refuse("setting-entry-exists", 409);
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findTrackers();
    startNotionAdd();
    typeInto("Key prefix", "ACME");
    typeInto("Database ID", NOTION_ID);

    clickSave();

    const line = await screen.findByText(
      "That tracker is already on the list. Nothing was saved. The list now shows what is stored.",
    );
    expect(line.getAttribute("role")).toBe("alert");
  });

  it("says why the server refused a tracker with no Connection", async () => {
    trackers.save = () => refuse("tracker-not-connected", 409);
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findTrackers();
    startNotionAdd();
    typeInto("Key prefix", "ACME");
    typeInto("Database ID", NOTION_ID);

    clickSave();

    await screen.findByText(
      "This tracker has no Connection in use. Save its token on Connections first.",
    );
    expect(screen.getByRole("textbox", { name: "Key prefix" })).toBeTruthy();
  });

  it("says at the list that a changed tracker was already removed", async () => {
    trackers.save = () => {
      trackers.entries = trackers.entries.filter((entry) => entry.id !== "32");
      return refuse("not-found", 404);
    };
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const row = await findRow("Jira");
    fireEvent.click(within(row).getByRole("button", { name: "Edit Jira" }));
    typeInto("Project keys", "WEB, PAY");

    clickSave();

    const region = await findTrackers();
    await waitFor(() => {
      expect(within(region).queryByRole("button", { name: "Edit Jira" })).toBe(
        null,
      );
    });
    const line = within(region).getByText(
      "That tracker was changed or removed since this page read it. Nothing was saved. The list now shows what is stored.",
    );
    expect(line.getAttribute("role")).toBe("alert");
    expect(screen.queryByRole("textbox", { name: "Project keys" })).toBe(null);
    await waitFor(() => {
      expect(document.activeElement).toBe(
        within(region).getByRole("button", { name: "Add projects" }),
      );
    });
  });

  it("leaves focus where the reader put it when a control arrives late", async () => {
    trackers.save = () => {
      trackers.entries = trackers.entries.filter((entry) => entry.id !== "32");
      return refuse("not-found", 404);
    };
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const row = await findRow("Jira");
    fireEvent.click(within(row).getByRole("button", { name: "Edit Jira" }));
    typeInto("Project keys", "WEB, PAY");
    const elsewhere = screen.getByRole("button", { name: "Add board" });
    elsewhere.focus();

    clickSave();

    await screen.findByRole("button", { name: "Add projects" });
    expect(document.activeElement).toBe(elsewhere);
  });

  it("hands focus to the new row when the form it sat in closes", async () => {
    trackers.entries = [];
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const jira = await findRow("Jira");
    fireEvent.click(within(jira).getByRole("button", { name: "Add projects" }));
    typeInto("Project keys", "WEB");
    within(jira).getByRole("button", { name: "Save" }).focus();

    clickSave();

    await screen.findByText("Jira tracker added.");
    await waitFor(() => {
      expect(document.activeElement).toBe(
        within(jira).getByRole("button", { name: "Edit Jira" }),
      );
    });
  });

  it("closes the form when its tracker drops off the list", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const jira = await findRow("Jira");
    fireEvent.click(within(jira).getByRole("button", { name: "Edit Jira" }));
    trackers.entries = trackers.entries.filter((entry) => entry.id !== "32");
    const github = await findRow("GitHub Issues");

    fireEvent.click(
      within(github).getByRole("button", { name: "Remove GitHub Issues" }),
    );

    const line = await screen.findByText(
      "That tracker was changed or removed since this page read it. Nothing was saved. The list now shows what is stored.",
    );
    expect(line.getAttribute("role")).toBe("alert");
    expect(screen.queryByRole("textbox", { name: "Project keys" })).toBe(null);
  });

  it("keeps an open add form when a re-read shows its kind taken", async () => {
    trackers.entries = trackers.entries.filter((entry) => entry.id === "31");
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const jira = await findRow("Jira");
    fireEvent.click(within(jira).getByRole("button", { name: "Add projects" }));
    typeInto("Project keys", "WEB");
    trackers.entries = [
      ...trackers.entries,
      { id: "32", tracker: { kind: "jira", projectKeys: ["OPS"] } },
    ];
    const github = await findRow("GitHub Issues");

    fireEvent.click(
      within(github).getByRole("button", { name: "Remove GitHub Issues" }),
    );

    await within(jira).findByRole("button", { name: "Edit Jira" });
    expect(
      within(jira).getByRole("form", { name: "New Jira tracker" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("textbox", { name: "Project keys" }),
    ).toHaveProperty("value", "WEB");
  });

  it("hands focus to the row's Edit when a held add form is cancelled", async () => {
    trackers.entries = trackers.entries.filter((entry) => entry.id === "31");
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const jira = await findRow("Jira");
    fireEvent.click(within(jira).getByRole("button", { name: "Add projects" }));
    trackers.entries = [
      ...trackers.entries,
      { id: "32", tracker: { kind: "jira", projectKeys: ["OPS"] } },
    ];
    const github = await findRow("GitHub Issues");
    fireEvent.click(
      within(github).getByRole("button", { name: "Remove GitHub Issues" }),
    );
    const edit = await within(jira).findByRole("button", { name: "Edit Jira" });
    const form = within(jira).getByRole("form", { name: "New Jira tracker" });

    fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));

    expect(document.activeElement).toBe(edit);
  });

  it("hands focus to the notice when the tracker being edited is gone", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const jira = await findRow("Jira");
    fireEvent.click(within(jira).getByRole("button", { name: "Edit Jira" }));
    screen.getByRole("textbox", { name: "Project keys" }).focus();
    trackers.entries = trackers.entries.filter((entry) => entry.id !== "32");

    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

    const line = await screen.findByText(
      "That tracker was changed or removed since this page read it. Nothing was saved. The list now shows what is stored.",
    );
    expect(screen.queryByRole("textbox", { name: "Project keys" })).toBe(null);
    expect(document.activeElement).toBe(line);
  });

  it("keeps Edit and Add off while a save is out", async () => {
    let answer: (response: Response) => void = () => undefined;
    trackers.save = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    mountInstance(InstanceSectionIds.CONNECTIONS);
    const jira = await findRow("Jira");
    fireEvent.click(within(jira).getByRole("button", { name: "Edit Jira" }));
    typeInto("Project keys", "WEB, PAY");
    clickSave();
    await waitFor(() => {
      expect(listWrites("PUT")).toHaveLength(1);
    });

    const github = await findRow("GitHub Issues");
    const edit = within(github).getByRole("button", {
      name: "Edit GitHub Issues",
    });
    fireEvent.click(edit);

    const add = screen.getByRole("button", { name: "Add board" });
    fireEvent.click(add);

    expect(edit.getAttribute("aria-disabled")).toBe("true");
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("textbox", { name: "Project keys" })).toBeTruthy();
    answer(refuse("setting-changed-since-read", 409));
    await waitFor(() => {
      expect(edit.getAttribute("aria-disabled")).toBe(null);
    });
  });

  it("keeps an open form and its draft when the Connections read recovers", async () => {
    server.connectionsFail = true;
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await screen.findByText("The connections could not be read");
    await findTrackers();
    startNotionAdd();
    typeInto("Key prefix", "ACME");
    const prefix = screen.getByRole("textbox", { name: "Key prefix" });
    prefix.focus();
    server.connectionsFail = false;

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect((await findRow("Notion")).textContent).toContain("Connected");
    expect(screen.getByRole("textbox", { name: "Key prefix" })).toBe(prefix);
    expect(prefix).toHaveProperty("value", "ACME");
    expect(document.activeElement).toBe(prefix);
  });

  it("keeps an open form and its draft while a Connections retry is out", async () => {
    server.connectionsFail = true;
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await screen.findByText("The connections could not be read");
    await findTrackers();
    startNotionAdd();
    typeInto("Key prefix", "ACME");
    const prefix = screen.getByRole("textbox", { name: "Key prefix" });
    let answer: (response: Response) => void = () => undefined;
    server.connectionsRead = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(
        screen
          .getByRole("button", { name: "Try again" })
          .getAttribute("aria-busy"),
      ).toBe("true");
    });

    expect(screen.getByRole("textbox", { name: "Key prefix" })).toBe(prefix);
    expect(prefix).toHaveProperty("value", "ACME");
    answer(Response.json({ connections: server.connections }));
    expect((await findRow("Notion")).textContent).toContain("Connected");
    expect(screen.getByRole("textbox", { name: "Key prefix" })).toBe(prefix);
    expect(prefix).toHaveProperty("value", "ACME");
  });

  it("offers no add while the trackers cannot be read, and keeps the rows", async () => {
    trackers.read = () => refuse("internal-error", 500);
    mountInstance(InstanceSectionIds.CONNECTIONS);

    await screen.findByText("The trackers could not be read.");

    expect(screen.queryByRole("button", { name: "Add board" })).toBe(null);
    expect((await findRow("Notion")).textContent).toContain("Connected");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("keeps the tracker rows while a retried trackers read is out", async () => {
    trackers.read = () => refuse("internal-error", 500);
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await screen.findByText("The trackers could not be read.");
    let answer: (response: Response) => void = () => undefined;
    trackers.read = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(
        screen
          .getByRole("button", { name: "Try again" })
          .getAttribute("aria-busy"),
      ).toBe("true");
    });

    expect((await findRow("Notion")).textContent).toContain("Connected");
    answer(refuse("internal-error", 500));
    await waitFor(() => {
      expect(
        screen
          .getByRole("button", { name: "Try again" })
          .getAttribute("aria-busy"),
      ).toBe(null);
    });
  });

  it("lifts the leave prompt for its own form on a same-tab sign-in", async () => {
    vi.stubGlobal(
      "open",
      vi.fn<typeof window.open>(() => null),
    );
    mountInstance(InstanceSectionIds.CONNECTIONS, 42);
    await findTrackers();
    startNotionAdd();
    typeInto("Key prefix", "ACME");
    typeInto("Database ID", NOTION_ID);
    clickSave();
    fireEvent.click(
      await screen.findByRole("button", { name: "Continue with GitHub" }),
    );
    const link = await screen.findByRole("link", {
      name: "Sign in in this tab",
    });
    expect(shouldPromptOnLeave()).toBe(true);

    fireEvent.click(link);

    expect(shouldPromptOnLeave()).toBe(false);
  });
});
