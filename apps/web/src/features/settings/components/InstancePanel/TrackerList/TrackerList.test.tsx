// @vitest-environment jsdom
// The trackers through the Instance panel that mounts them: the real config
// read and save over a stubbed server, with the trackers routes stubbed here.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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
  /** What a read answers; absent lists the entries. */
  read?: (() => Response) | undefined;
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

async function findTrackers(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "Trackers" });
}

async function findRow(text: string): Promise<HTMLElement> {
  const region = await findTrackers();
  const rows = within(region).getAllByRole("listitem");
  const row = rows.find((item) => item.textContent.includes(text));
  if (row === undefined) {
    throw new Error(`no tracker row holds ${text}`);
  }
  return row;
}

/** Opens the Add tracker menu and picks Notion, the one kind the fixture leaves free. */
function startNotionAdd(): void {
  fireEvent.click(screen.getByRole("button", { name: "Add tracker" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Notion" }));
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
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the trackers on Connections", () => {
  it("lists each stored tracker with its mark, kind and ids", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const github = await findRow("GitHub Issues");
    expect(github.textContent).toContain("acme/tickets");
    expect(github.querySelector("[aria-hidden='true'] svg")).not.toBeNull();
    expect((await findRow("Jira")).textContent).toContain("WEB, OPS");
  });

  it("says on a board's row where its Connection stands", async () => {
    trackers.entries = [
      ...trackers.entries,
      {
        id: "33",
        tracker: { kind: "notion", keyPrefix: "ACME", databaseId: NOTION_ID },
      },
    ];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const notion = await findRow("ACME");
    await within(notion).findByTitle("Notion Connection");
    const jira = await findRow("Jira");
    const github = await findRow("GitHub Issues");

    expect(within(notion).getByTitle("Notion Connection").textContent).toBe(
      "Connected",
    );
    expect(within(jira).getByTitle("Jira Connection").textContent).toBe(
      "Not connected",
    );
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
      screen.getByRole("button", { name: "Add tracker" }),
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

  it("titles the new tracker's form with the kind the menu chose", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findTrackers();

    startNotionAdd();

    const form = screen.getByRole("form", { name: "New Notion tracker" });
    expect(within(form).getByText("New Notion tracker")).toBeTruthy();
    expect(within(form).queryByRole("radio")).toBe(null);
  });

  it("offers no second GitHub or Jira tracker", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findTrackers();
    fireEvent.click(screen.getByRole("button", { name: "Add tracker" }));

    const kinds = screen.getByRole("menu");
    const github = within(kinds).getByRole("menuitem", {
      name: /GitHub Issues/,
    });
    const jira = within(kinds).getByRole("menuitem", { name: /Jira/ });
    const notion = within(kinds).getByRole("menuitem", { name: "Notion" });
    expect(github.getAttribute("aria-disabled")).toBe("true");
    expect(github.textContent).toContain(
      "This instance already has a GitHub Issues tracker.",
    );
    expect(jira.getAttribute("aria-disabled")).toBe("true");
    expect(notion.getAttribute("aria-disabled")).toBe(null);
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
    expect((await findRow("Jira")).textContent).toContain("PAY");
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

    const add = screen.getByRole("button", { name: "Add tracker" });
    fireEvent.click(add);

    expect(edit.getAttribute("aria-disabled")).toBe("true");
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("textbox", { name: "Project keys" })).toBeTruthy();
    answer(refuse("setting-changed-since-read", 409));
    await waitFor(() => {
      expect(edit.getAttribute("aria-disabled")).toBe(null);
    });
  });

  it("keeps Add off while the trackers cannot be read", async () => {
    trackers.read = () => refuse("internal-error", 500);
    mountInstance(InstanceSectionIds.CONNECTIONS);

    await screen.findByText("The trackers could not be read.");

    const add = screen.getByRole("button", { name: "Add tracker" });
    expect(add.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(add);
    expect(screen.queryByRole("textbox", { name: "Key prefix" })).toBe(null);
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
