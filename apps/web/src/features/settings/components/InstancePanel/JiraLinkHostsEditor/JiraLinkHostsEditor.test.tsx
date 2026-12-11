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

async function findEditor(): Promise<HTMLElement> {
  return screen.findByRole("group", { name: "Jira link hosts" });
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
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the Jira link hosts", () => {
  it("lists the stored hosts, one field each, in place of a read-only row", async () => {
    mountInstance(InstanceSectionIds.CONNECTIONS);

    const editor = await findEditor();
    expect(getHost(1).value).toBe("jira.acme.example");
    expect(editor.textContent).toContain("atlassian.net");
    expect(
      screen.queryByText("Jira link hosts", { selector: "dt" }),
    ).toBeNull();
  });

  it("names the Jira entry the config file still sets", async () => {
    server.leftovers = { "jira-link-hosts": "contextSources.jira" };
    mountInstance(InstanceSectionIds.CONNECTIONS);

    await findEditor();
    const band = screen.getByRole("region", { name: "Leftover settings" });
    const line = screen
      .getAllByText("contextSources.jira")
      .find((element) => !band.contains(element));
    expect(line?.tagName).toBe("CODE");
    expect(line?.parentElement?.textContent).toBe(
      "Remove contextSources.jira from the config file. That line is no longer read.",
    );
  });

  it("offers an empty list to add to when none is stored", async () => {
    server.linkHosts = [];
    mountInstance(InstanceSectionIds.CONNECTIONS);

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
});
