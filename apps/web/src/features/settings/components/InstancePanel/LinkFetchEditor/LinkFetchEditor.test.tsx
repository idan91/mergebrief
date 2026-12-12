// @vitest-environment jsdom
// The link fetching form through the Instance panel that mounts it: the
// real save and its dialogs, over a stubbed server.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { encodeSettingsPassphrase, SETTINGS_PASSPHRASE_HEADER } from "contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../types";
import {
  mountInstance,
  refuse,
  stubSettingsServer,
  type SentRequest,
  type StubSettingsServer,
} from "../value-save/test-utils";

const LINK_FETCH_PATH = "/api/instance-settings/link-fetch";

interface StoredForm {
  mode: string;
  hosts: string[];
  maxTotalChars: number;
}

let server: StubSettingsServer;
let form: StoredForm;
let saves: SentRequest[];
/** What the next link fetching save answers; absent is the success. */
let nextSave: (() => Response) | undefined;
/** What a link fetching save waits on before it answers; absent answers at once. */
let saveHold: Promise<void> | undefined;

function writeFormKeys(): void {
  const hosts =
    form.hosts.length === 0
      ? { key: "link-fetch-hosts", livesIn: "database" }
      : {
          key: "link-fetch-hosts",
          livesIn: "database",
          value: { type: "list", items: form.hosts },
        };
  server.extraKeys = [
    {
      key: "link-fetch-mode",
      livesIn: "database",
      value: { type: "scalar", scalar: form.mode },
    },
    hosts,
    {
      key: "link-fetch-max-chars",
      livesIn: "database",
      value: { type: "scalar", scalar: form.maxTotalChars },
    },
  ];
}

/** The form a save's body sends, as the server would store it. */
function readSentForm(body: unknown): StoredForm {
  const value =
    typeof body === "object" && body !== null && "value" in body
      ? body.value
      : undefined;
  const sent = typeof value === "object" && value !== null ? value : {};
  const mode = "mode" in sent && typeof sent.mode === "string" ? sent.mode : "";
  const hosts =
    "hosts" in sent && Array.isArray(sent.hosts)
      ? sent.hosts.filter((host): host is string => typeof host === "string")
      : [];
  const maxTotalChars =
    "maxTotalChars" in sent && typeof sent.maxTotalChars === "number"
      ? sent.maxTotalChars
      : 40_000;
  return { mode, hosts, maxTotalChars };
}

function saveForm(body: unknown): Response {
  if (nextSave !== undefined) {
    const answer = nextSave();
    nextSave = undefined;
    return answer;
  }
  form = readSentForm(body);
  server.revision += 1;
  writeFormKeys();
  return Response.json({ revision: String(server.revision), value: form });
}

/** Puts the link fetching route in front of the panel's stubbed server. */
function stubLinkFetchRoute(): void {
  const inner = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>((input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.split("?")[0] !== LINK_FETCH_PATH) {
        return inner(input, init);
      }
      const body: unknown =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      saves.push({
        method: init?.method ?? "GET",
        path: LINK_FETCH_PATH,
        search: url.split("?")[1] ?? "",
        body,
        passphrase:
          new Headers(init?.headers).get(SETTINGS_PASSPHRASE_HEADER) ??
          undefined,
      });
      return (saveHold ?? Promise.resolve()).then(() => saveForm(body));
    }),
  );
}

function storeForm(stored: StoredForm): void {
  form = stored;
  writeFormKeys();
}

async function findMode(name: string): Promise<HTMLInputElement> {
  const group = await screen.findByRole("group", { name: "Mode" });
  return within(group).getByRole<HTMLInputElement>("radio", { name });
}

async function chooseMode(name: string): Promise<void> {
  fireEvent.click(await findMode(name));
}

function getHost(number: number): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>("textbox", {
    name: `Host ${String(number)}`,
  });
}

function typeInto(field: HTMLInputElement, text: string): void {
  fireEvent.change(field, { target: { value: text } });
}

function clickSave(): void {
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}

beforeEach(() => {
  server = stubSettingsServer();
  saves = [];
  nextSave = undefined;
  saveHold = undefined;
  storeForm({ mode: "public", hosts: [], maxTotalChars: 40_000 });
  stubLinkFetchRoute();
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the link fetching form", () => {
  it("shows the stored form in place of the read-only rows", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    expect((await findMode("Public")).checked).toBe(true);
    expect(screen.queryByRole("group", { name: "Allowed hosts" })).toBeNull();
    expect(
      screen.getByRole<HTMLInputElement>("textbox", {
        name: "Linked text per brief",
      }).value,
    ).toBe("40000");
    expect(screen.queryByText("Mode", { selector: "dt" })).toBeNull();
  });

  it("lists an allowlist's hosts, one field each", async () => {
    storeForm({
      mode: "allowlist",
      hosts: ["docs.example.com", "wiki.example.org"],
      maxTotalChars: 9000,
    });
    mountInstance(InstanceSectionIds.CONNECTIONS);

    expect((await findMode("Allowlist")).checked).toBe(true);
    expect([getHost(1).value, getHost(2).value]).toEqual([
      "docs.example.com",
      "wiki.example.org",
    ]);
  });

  it("keeps Save off until something is edited", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findMode("Public");

    expect(
      screen
        .getByRole("button", { name: "Save" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  });

  it("saves a move to off with no hosts and no passphrase", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await chooseMode("Off");

    clickSave();

    await screen.findByText("Saved");
    expect(saves.map((sent) => sent.body)).toEqual([
      { value: { mode: "off", maxTotalChars: 40_000 }, readRevision: "12" },
    ]);
    expect(saves[0]?.passphrase).toBeUndefined();
  });

  it("adds an empty host row when the allowlist is chosen", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    await chooseMode("Allowlist");

    expect(getHost(1).value).toBe("");
    expect(
      screen.getByText("Add at least one host, or choose another mode."),
    ).toBeTruthy();
  });

  it("saves the allowlist's hosts as one form, each host once", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await chooseMode("Allowlist");
    typeInto(getHost(1), "docs.example.com");
    fireEvent.click(screen.getByRole("button", { name: "Add host" }));
    typeInto(getHost(2), " docs.example.com ");

    clickSave();

    await screen.findByText("Saved");
    expect(saves.map((sent) => sent.body)).toEqual([
      {
        value: {
          mode: "allowlist",
          hosts: ["docs.example.com"],
          maxTotalChars: 40_000,
        },
        readRevision: "12",
      },
    ]);
  });

  it("refuses a URL as a host on the page, sending nothing", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await chooseMode("Allowlist");
    typeInto(getHost(1), "https://docs.example.com/guide");

    expect(getHost(1).getAttribute("aria-invalid")).toBe("true");
    expect(
      screen.getByText(/Each host must be an exact lowercase host name/),
    ).toBeTruthy();
    clickSave();
    expect(saves).toEqual([]);
  });

  it("refuses a budget that is not a whole number above zero", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findMode("Public");
    const budget = screen.getByRole<HTMLInputElement>("textbox", {
      name: "Linked text per brief",
    });

    typeInto(budget, "0");
    clickSave();

    expect(
      screen.getByText("Enter a whole number of characters, 1 or more."),
    ).toBeTruthy();
    expect(saves).toEqual([]);
  });

  it("lands on the new row after Add host, and on the next row after Remove", async () => {
    storeForm({
      mode: "allowlist",
      hosts: ["a.example.com", "b.example.com"],
      maxTotalChars: 40_000,
    });
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findMode("Allowlist");

    fireEvent.click(screen.getByRole("button", { name: "Remove host 1" }));
    await waitFor(() => {
      expect(document.activeElement).toBe(getHost(1));
    });
    expect(getHost(1).value).toBe("b.example.com");

    fireEvent.click(screen.getByRole("button", { name: "Add host" }));
    await waitFor(() => {
      expect(document.activeElement).toBe(getHost(2));
    });
  });

  it("lands on Add host when the last row is removed", async () => {
    storeForm({
      mode: "allowlist",
      hosts: ["a.example.com"],
      maxTotalChars: 40_000,
    });
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findMode("Allowlist");

    fireEvent.click(screen.getByRole("button", { name: "Remove host 1" }));

    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Add host" }),
      );
    });
  });

  it("is clean again when the mode goes away and comes back", async () => {
    storeForm({
      mode: "allowlist",
      hosts: ["a.example.com"],
      maxTotalChars: 40_000,
    });
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await chooseMode("Off");
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();

    await chooseMode("Allowlist");

    expect(
      screen
        .getByRole("button", { name: "Save" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    expect(getHost(1).value).toBe("a.example.com");
  });

  it("puts the stored form back on Cancel and lands on the mode", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await chooseMode("Off");

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    const publicMode = await findMode("Public");
    expect(publicMode.checked).toBe(true);
    await waitFor(() => {
      expect(document.activeElement).toBe(publicMode);
    });
  });

  it("says a public save reads any public link, once it is saved", async () => {
    storeForm({ mode: "off", hosts: [], maxTotalChars: 40_000 });
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await chooseMode("Public");
    expect(screen.queryByText(/Link fetching is public/)).toBeNull();

    clickSave();

    expect(
      (await screen.findByText(/Link fetching is public/)).getAttribute("role"),
    ).toBe("status");
  });

  it("says why the server refused the form, keeping the draft", async () => {
    nextSave = () => refuse("link-fetch-invalid", 400);
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await chooseMode("Off");

    clickSave();

    expect(await screen.findByText(/Link fetching was not saved/)).toBeTruthy();
    expect((await findMode("Off")).checked).toBe(true);
  });

  it("keeps a host typed while the save is out once the save lands", async () => {
    storeForm({
      mode: "allowlist",
      hosts: ["a.example.com"],
      maxTotalChars: 40_000,
    });
    let release: () => void = () => {};
    saveHold = new Promise<void>((resolve) => {
      release = resolve;
    });
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findMode("Allowlist");
    typeInto(getHost(1), "b.example.com");

    clickSave();
    await waitFor(() => {
      expect(saves).toHaveLength(1);
    });
    typeInto(getHost(1), "c.example.com");
    release();

    await waitFor(() => {
      expect(form.hosts).toEqual(["b.example.com"]);
    });
    await waitFor(() => {
      expect(
        screen
          .getByRole("button", { name: "Save" })
          .getAttribute("aria-disabled"),
      ).toBeNull();
    });
    expect(getHost(1).value).toBe("c.example.com");
  });

  it("names both forms when another Operator saved first", async () => {
    nextSave = () => {
      storeForm({ mode: "off", hosts: [], maxTotalChars: 40_000 });
      server.revision += 1;
      return refuse("setting-changed-since-read", 409);
    };
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await chooseMode("Allowlist");
    typeInto(getHost(1), "docs.example.com");

    clickSave();

    const notice = await screen.findByRole("group", {
      name: "Not saved: the value changed while you were editing",
    });
    expect(notice.textContent).toContain("The saved value is now off.");
    expect(
      within(notice).getByRole("button", {
        name: "Review my allowlist (1 host)",
      }),
    ).toBeTruthy();
  });

  it("lists what differs when both forms read the same in words", async () => {
    storeForm({
      mode: "allowlist",
      hosts: ["a.example.com"],
      maxTotalChars: 40_000,
    });
    nextSave = () => {
      storeForm({
        mode: "allowlist",
        hosts: ["c.example.com"],
        maxTotalChars: 30_000,
      });
      server.revision += 1;
      return refuse("setting-changed-since-read", 409);
    };
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findMode("Allowlist");
    typeInto(getHost(1), "b.example.com");

    clickSave();

    const notice = await screen.findByRole("group", {
      name: "Not saved: the value changed while you were editing",
    });
    const lines = within(notice)
      .getAllByRole("listitem")
      .map((line) => line.textContent);
    expect(lines).toEqual([
      "Newb.example.com",
      "Removedc.example.com",
      "ChangedLinked text per brief: 30,000 to 40,000 characters",
    ]);
    const described = notice.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(described).toHaveLength(2);
  });
});

describe("the link fetching form on an instance with a host passphrase", () => {
  beforeEach(() => {
    server.passphraseOn = true;
  });

  it("asks for the passphrase before a wider mode, naming the change", async () => {
    storeForm({ mode: "off", hosts: [], maxTotalChars: 40_000 });
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await chooseMode("Public");

    clickSave();

    const dialog = await screen.findByRole("dialog", {
      name: "Enter the host passphrase to save",
    });
    expect(dialog.textContent).toContain("Link fetching from off to public");
    fireEvent.change(within(dialog).getByLabelText("Host passphrase"), {
      target: { value: "correct horse" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Saved");
    expect(saves.map((sent) => sent.passphrase)).toEqual([
      encodeSettingsPassphrase("correct horse"),
    ]);
  });

  it("asks for the passphrase before a new host, beside a removed one", async () => {
    storeForm({
      mode: "allowlist",
      hosts: ["a.example.com"],
      maxTotalChars: 40_000,
    });
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findMode("Allowlist");
    typeInto(getHost(1), "b.example.com");

    clickSave();

    expect(
      await screen.findByRole("dialog", {
        name: "Enter the host passphrase to save",
      }),
    ).toBeTruthy();
    expect(saves).toEqual([]);
  });

  it("lists the hosts added and removed and the budget in the dialog", async () => {
    storeForm({
      mode: "allowlist",
      hosts: ["a.example.com"],
      maxTotalChars: 40_000,
    });
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findMode("Allowlist");
    typeInto(getHost(1), "b.example.com");
    typeInto(
      screen.getByRole<HTMLInputElement>("textbox", {
        name: "Linked text per brief",
      }),
      "20000",
    );

    clickSave();

    const dialog = await screen.findByRole("dialog", {
      name: "Enter the host passphrase to save",
    });
    const lines = within(dialog)
      .getAllByRole("listitem")
      .map((line) => line.textContent);
    expect(lines).toEqual([
      "Newb.example.com",
      "Removeda.example.com",
      "ChangedLinked text per brief: 40,000 to 20,000 characters",
    ]);
  });

  it("narrows to off with no passphrase", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await chooseMode("Off");

    clickSave();

    await screen.findByText("Saved");
    expect(saves[0]?.passphrase).toBeUndefined();
  });

  it("says widening is locked when too many passphrases were wrong", async () => {
    nextSave = () => refuse("settings-passphrase-locked", 429);
    storeForm({ mode: "off", hosts: [], maxTotalChars: 40_000 });
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await chooseMode("Public");
    clickSave();
    const dialog = await screen.findByRole("dialog", {
      name: "Enter the host passphrase to save",
    });
    fireEvent.change(within(dialog).getByLabelText("Host passphrase"), {
      target: { value: "guess" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(
      await screen.findByText(/Widening link fetching is locked/),
    ).toBeTruthy();
  });
});
