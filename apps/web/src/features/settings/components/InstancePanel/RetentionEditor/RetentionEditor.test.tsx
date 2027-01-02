// @vitest-environment jsdom
// The two retention rows through the Instance panel that mounts them: the
// typed confirmation, the real save and its dialogs, over a stubbed server.
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { encodeSettingsPassphrase } from "contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../types";
import {
  AUDIT_RETENTION_PATH,
  listSaves,
  mountInstance,
  refuse,
  stubSettingsServer,
  type StubSettingsServer,
} from "../value-save/test-utils";

const PULLS = "Closed pull requests";
const AUDIT = "Audit history";
let server: StubSettingsServer;

async function findTrigger(label: string, shown: string): Promise<HTMLElement> {
  return screen.findByRole("button", { name: `${label} ${shown}` });
}

async function choose(
  label: string,
  shown: string,
  next: string,
): Promise<void> {
  const trigger = await findTrigger(label, shown);
  await act(async () => {
    trigger.focus();
    fireEvent.click(trigger);
  });
  const list = await screen.findByRole("listbox");
  // The open list takes focus a frame later. jsdom, unlike a browser, would
  // still give it to a row of the closed, inert list.
  await waitFor(() => {
    expect(list.contains(document.activeElement)).toBe(true);
  });
  fireEvent.click(within(list).getByRole("option", { name: next }));
}

function findConfirm(window: string): Promise<HTMLElement> {
  return screen.findByRole("group", {
    name: `Shorten to ${window}?`,
  });
}

function typeConfirmation(confirm: HTMLElement, text: string): void {
  const field = within(confirm).getByLabelText(/to confirm/);
  fireEvent.change(field, { target: { value: text } });
}

/** The form a row's menu sits in, which holds its save and what the save says. */
async function findRow(label: string, shown: string): Promise<HTMLElement> {
  const form = (await findTrigger(label, shown)).closest("form");
  if (form === null) {
    throw new Error(`no form holds the ${label} row`);
  }
  return form;
}

async function clickSave(label: string, shown: string): Promise<void> {
  const row = await findRow(label, shown);
  fireEvent.click(within(row).getByRole("button", { name: "Save" }));
}

beforeEach(() => {
  server = stubSettingsServer();
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the retention rows", () => {
  it("shows each stored window, keep forever for no window", async () => {
    mountInstance(InstanceSectionIds.DATA);

    expect(await findTrigger(PULLS, "Keep forever")).toBeTruthy();
    expect(await findTrigger(AUDIT, "365 days")).toBeTruthy();
  });

  it("offers the presets shortest first, then keep forever", async () => {
    mountInstance(InstanceSectionIds.DATA);
    const trigger = await findTrigger(AUDIT, "365 days");

    await act(async () => {
      fireEvent.click(trigger);
    });

    const options = within(await screen.findByRole("listbox"))
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual([
      "30 days",
      "90 days",
      "180 days",
      "365 days",
      "730 days",
      "Keep forever",
    ]);
  });

  it("lists a stored window that is no preset in its place", async () => {
    server.pullRequestRetention = 45;
    mountInstance(InstanceSectionIds.DATA);
    const trigger = await findTrigger(PULLS, "45 days");

    await act(async () => {
      fireEvent.click(trigger);
    });

    const options = within(await screen.findByRole("listbox"))
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual([
      "7 days",
      "30 days",
      "45 days",
      "90 days",
      "180 days",
      "365 days",
      "Keep forever",
    ]);
  });

  it("saves a longer window with Save and asks for no confirmation", async () => {
    mountInstance(InstanceSectionIds.DATA);
    await choose(AUDIT, "365 days", "730 days");

    expect(screen.queryByRole("group", { name: /^Shorten to / })).toBeNull();
    await clickSave(AUDIT, "730 days");

    await screen.findByText("Saved");
    expect(
      listSaves(server, AUDIT_RETENTION_PATH).map((sent) => sent.body),
    ).toEqual([{ value: 730, readRevision: "12" }]);
  });

  it("saves keep forever with Save and asks for no confirmation", async () => {
    mountInstance(InstanceSectionIds.DATA);
    await choose(AUDIT, "365 days", "Keep forever");

    await clickSave(AUDIT, "Keep forever");

    await screen.findByText("Saved");
    expect(
      listSaves(server, AUDIT_RETENTION_PATH).map((sent) => sent.body),
    ).toEqual([{ value: null, readRevision: "12" }]);
  });

  it("asks for the shorter window typed back before it saves", async () => {
    mountInstance(InstanceSectionIds.DATA);
    await choose(AUDIT, "365 days", "90 days");

    const confirm = await findConfirm("90 days");
    expect(confirm.textContent).toContain(
      "The next nightly purge permanently deletes audit entries older than 90 days.",
    );
    expect(confirm.textContent).toContain("Saving deletes nothing.");
    const row = await findRow(AUDIT, "90 days");
    expect(within(row).queryByRole("button", { name: "Save" })).toBeNull();
    const shorten = within(confirm).getByRole("button", {
      name: "Shorten to 90 days",
    });
    expect(shorten.getAttribute("aria-disabled")).toBe("true");

    fireEvent.click(shorten);
    typeConfirmation(confirm, "9 days");
    fireEvent.click(shorten);
    fireEvent.submit(row);
    expect(listSaves(server, AUDIT_RETENTION_PATH)).toEqual([]);

    typeConfirmation(confirm, " 90  DAYS ");
    expect(shorten.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(shorten);

    await screen.findByText("Saved");
    expect(
      listSaves(server, AUDIT_RETENTION_PATH).map((sent) => sent.body),
    ).toEqual([{ value: 90, readRevision: "12" }]);
    expect(await findTrigger(AUDIT, "90 days")).toBeTruthy();
    expect(screen.queryByRole("group", { name: /^Shorten to / })).toBeNull();
  });

  it("asks for confirmation for a first window after keep forever", async () => {
    mountInstance(InstanceSectionIds.DATA);
    await choose(PULLS, "Keep forever", "365 days");

    const confirm = await findConfirm("365 days");
    expect(confirm.textContent).toContain(
      "The next nightly purge permanently deletes local records and briefs for PRs closed over 365 days ago.",
    );
  });

  it("puts the stored window back when the confirmation is cancelled", async () => {
    mountInstance(InstanceSectionIds.DATA);
    await choose(AUDIT, "365 days", "30 days");
    const confirm = await findConfirm("30 days");

    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));

    const trigger = await findTrigger(AUDIT, "365 days");
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
    expect(screen.queryByRole("group", { name: /^Shorten to / })).toBeNull();
    expect(listSaves(server, AUDIT_RETENTION_PATH)).toEqual([]);
  });

  it("says the server's refusal under the confirmation and keeps the choice", async () => {
    server.dataSave = () => refuse("retention-days-invalid", 400);
    mountInstance(InstanceSectionIds.DATA);
    await choose(AUDIT, "365 days", "30 days");
    const confirm = await findConfirm("30 days");

    typeConfirmation(confirm, "30 days");
    fireEvent.click(within(confirm).getByRole("button", { name: /Shorten/ }));

    expect((await within(confirm).findByRole("alert")).textContent).toBe(
      "The retention window was not saved. Use a whole number of days up to 36,500, at least 1 for pull requests and 30 for audit history, or keep forever.",
    );
    expect(await findTrigger(AUDIT, "30 days")).toBeTruthy();
  });
});

describe("a retention save refused as stale", () => {
  it("names both windows after the typed confirmation", async () => {
    server.dataSave = () => {
      server.auditRetention = 90;
      server.revision += 1;
      return refuse("setting-changed-since-read", 409);
    };
    mountInstance(InstanceSectionIds.DATA);
    await choose(AUDIT, "365 days", "30 days");
    const confirm = await findConfirm("30 days");

    typeConfirmation(confirm, "30 days");
    fireEvent.click(within(confirm).getByRole("button", { name: /Shorten/ }));

    const notice = await screen.findByRole("group", {
      name: "Not saved: the value changed while you were editing",
    });
    expect(notice.textContent).toContain(
      "The saved value is now 90 days. The field still holds 30 days.",
    );
    expect(listSaves(server, AUDIT_RETENTION_PATH)).toHaveLength(1);
  });
});

describe("the retention rows on an instance with a host passphrase", () => {
  beforeEach(() => {
    server.passphraseOn = true;
  });

  it("asks for the passphrase after the typed window; the save erases none", async () => {
    mountInstance(InstanceSectionIds.DATA);
    await choose(AUDIT, "365 days", "90 days");
    const confirm = await findConfirm("90 days");
    typeConfirmation(confirm, "90 days");

    fireEvent.click(within(confirm).getByRole("button", { name: /Shorten/ }));

    const dialog = await screen.findByRole("dialog", {
      name: "Enter the host passphrase to save",
    });
    expect(dialog.textContent).toContain(
      "Audit history from 365 days to 90 days",
    );
    expect(dialog.textContent).toContain("Nothing is erased when you save.");
    expect(dialog.textContent).toContain(
      "The next nightly purge permanently deletes audit entries older than 90 days.",
    );
    expect(listSaves(server, AUDIT_RETENTION_PATH)).toEqual([]);
    fireEvent.change(within(dialog).getByLabelText("Host passphrase"), {
      target: { value: "correct horse" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await screen.findByText("Saved");
    expect(
      listSaves(server, AUDIT_RETENTION_PATH).map((sent) => sent.passphrase),
    ).toEqual([encodeSettingsPassphrase("correct horse")]);
  });

  it("lengthens a window with no passphrase", async () => {
    mountInstance(InstanceSectionIds.DATA);
    await choose(AUDIT, "365 days", "730 days");

    await clickSave(AUDIT, "730 days");

    await screen.findByText("Saved");
    expect(
      screen.queryByRole("dialog", {
        name: "Enter the host passphrase to save",
      }),
    ).toBeNull();
    expect(
      listSaves(server, AUDIT_RETENTION_PATH).map((sent) => sent.passphrase),
    ).toEqual([undefined]);
  });

  it("says shortening is locked when too many passphrases were wrong", async () => {
    server.dataSave = () => refuse("settings-passphrase-locked", 429);
    mountInstance(InstanceSectionIds.DATA);
    await choose(AUDIT, "365 days", "90 days");
    const confirm = await findConfirm("90 days");
    typeConfirmation(confirm, "90 days");
    fireEvent.click(within(confirm).getByRole("button", { name: /Shorten/ }));
    const dialog = await screen.findByRole("dialog", {
      name: "Enter the host passphrase to save",
    });
    fireEvent.change(within(dialog).getByLabelText("Host passphrase"), {
      target: { value: "wrong" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    const row = await findRow(AUDIT, "90 days");
    expect((await within(row).findByRole("alert")).textContent).toBe(
      "Too many wrong passphrases, so nothing was saved. Shortening a window is locked for up to 15 minutes. Lengthening it still works.",
    );
  });
});
