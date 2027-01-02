// @vitest-environment jsdom
// The Jira link hosts through the Instance panel that mounts them: the real
// config read and save over a stubbed server.
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../types";
import {
  JIRA_LINK_HOSTS_PATH,
  listSaves,
  mountInstance,
  refuse,
  stubSettingsServer,
  type StubSettingsServer,
} from "../value-save/test-utils";

let server: StubSettingsServer;

/** The link hosts' Edit, in the region a connected Jira's Manage opens. */
async function findEdit(): Promise<HTMLElement> {
  const manage = await screen.findByRole("button", { name: "Manage Jira" });
  if (manage.getAttribute("aria-expanded") !== "true") {
    fireEvent.click(manage);
  }
  return screen.findByRole("button", { name: "Edit Jira link hosts" });
}

/** Opens the form under the Jira Connection's row and answers its fields. */
async function findEditor(): Promise<HTMLElement> {
  fireEvent.click(await findEdit());
  return screen.getByRole("group", { name: "Jira link hosts" });
}

function getHost(number: number): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>("textbox", {
    name: `Link host ${String(number)}`,
  });
}

function typeInto(field: HTMLInputElement, text: string): void {
  fireEvent.change(field, { target: { value: text } });
}

function addHost(): void {
  fireEvent.click(screen.getByRole("button", { name: "Add link host" }));
}

function clickSave(): void {
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}

beforeEach(() => {
  server = stubSettingsServer();
  server.linkHosts = ["jira.acme.example"];
  server.connections = [
    {
      id: "72",
      type: "jira",
      host: "https://acme.atlassian.net",
      site: "acme",
      state: "active",
      lastFour: "wxyz",
      setAt: "2026-12-01T10:00:00.000Z",
    },
  ];
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the Jira link hosts", () => {
  it("names the saved hosts on the Jira row with the form closed", async () => {
    server.linkHosts = ["jira.acme.example", "tickets.acme.example"];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const edit = await findEdit();
    const row = edit.closest("li");

    expect(row?.textContent).toContain("Jira");
    expect(row?.textContent).toContain(
      "Link hostsjira.acme.example, tickets.acme.example",
    );
    expect(edit.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("group", { name: "Jira link hosts" })).toBe(null);
  });

  it("drops the draft and returns to Edit when Cancel closes the form", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findEditor();
    typeInto(getHost(1), "tickets.acme.example");

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    const edit = await findEdit();
    expect(edit.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(edit);
    fireEvent.click(edit);
    expect(getHost(1).value).toBe("jira.acme.example");
  });

  it("lists the stored hosts, one field each, in place of a read-only row", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const editor = await findEditor();
    expect(getHost(1).value).toBe("jira.acme.example");
    expect(editor.textContent).toContain("atlassian.net");
    expect(
      screen.queryByText("Jira link hosts", { selector: "dt" }),
    ).toBeNull();
  });

  it("offers an empty list to add to when none is stored", async () => {
    server.linkHosts = [];
    mountInstance(InstanceSectionIds.CONNECTIONS);

    expect((await findEdit()).closest("li")?.textContent).toContain(
      "Link hostsNone",
    );
    const editor = await findEditor();
    expect(within(editor).queryAllByRole("textbox")).toEqual([]);
    expect(
      screen
        .getByRole("button", { name: "Save" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  });

  it("saves each host once with the read's revision and no passphrase", async () => {
    server.passphraseOn = true;
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findEditor();
    addHost();
    typeInto(getHost(2), " Docs.Acme.Example ");
    addHost();
    typeInto(getHost(3), "jira.acme.example");

    clickSave();

    await screen.findByText("Saved");
    const saves = listSaves(server, JIRA_LINK_HOSTS_PATH);
    expect(saves.map((sent) => sent.body)).toEqual([
      {
        hosts: ["jira.acme.example", "docs.acme.example"],
        readRevision: "12",
      },
    ]);
    expect(saves[0]?.passphrase).toBeUndefined();
  });

  it("lands on the new row after Add, and on Add after the last Remove", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findEditor();

    addHost();
    expect(document.activeElement).toBe(getHost(2));
    fireEvent.click(screen.getByRole("button", { name: "Remove link host 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove link host 1" }));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Add link host" }),
    );
  });

  it("refuses an atlassian.net host on the page, sending nothing", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findEditor();
    typeInto(getHost(1), "acme.atlassian.net");

    expect(getHost(1).getAttribute("aria-invalid")).toBe("true");
    expect(
      screen.getByText(
        "List the site's custom domains only. An atlassian.net host is the site itself.",
      ),
    ).toBeTruthy();
    clickSave();
    expect(listSaves(server, JIRA_LINK_HOSTS_PATH)).toEqual([]);
  });

  it("refuses a URL as a host on the page", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findEditor();
    typeInto(getHost(1), "https://jira.acme.example/browse");

    expect(getHost(1).getAttribute("aria-invalid")).toBe("true");
    expect(
      screen.getByText(
        "Each link host must be a host name, like jira.example.com, with no scheme, port or path.",
      ),
    ).toBeTruthy();
  });

  it("refuses a fifth host on the page", async () => {
    server.linkHosts = ["a.example", "b.example", "c.example", "d.example"];
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findEditor();
    addHost();
    typeInto(getHost(5), "e.example");

    expect(
      screen.getByText("A Jira site takes at most 4 link hosts."),
    ).toBeTruthy();
    clickSave();
    expect(listSaves(server, JIRA_LINK_HOSTS_PATH)).toEqual([]);
  });

  it("says why the server refused the list, keeping the draft", async () => {
    server.linkHostsSave = () => refuse("jira-link-hosts-invalid", 400);
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findEditor();
    addHost();
    typeInto(getHost(2), "docs.acme.example");

    clickSave();

    expect(
      await screen.findByText(/The link hosts were not saved/u),
    ).toBeTruthy();
    expect(getHost(2).value).toBe("docs.acme.example");
  });

  it("names both lists when another Operator saved first", async () => {
    server.linkHostsSave = () => {
      server.linkHosts = [];
      server.revision += 1;
      return refuse("setting-changed-since-read", 409);
    };
    mountInstance(InstanceSectionIds.CONNECTIONS);
    await findEditor();
    typeInto(getHost(1), "tickets.acme.example");

    clickSave();

    const notice = await screen.findByRole("group", {
      name: "Not saved: the value changed while you were editing",
    });
    expect(notice.textContent).toContain("The saved value is now 0 hosts.");
    fireEvent.click(
      within(notice).getByRole("button", { name: "Review my 1 host" }),
    );
    expect(getHost(1).value).toBe("tickets.acme.example");
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Add link host" }),
      );
    });
  });
});
