// @vitest-environment jsdom
// The attachment limits form through the Instance panel that mounts it: the
// real save and its dialogs, over a stubbed server.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../types";
import {
  ATTACHMENTS_PATH,
  listSaves,
  mountInstance,
  refuse,
  stubSettingsServer,
  type StubSettingsServer,
} from "../value-save/test-utils";

let server: StubSettingsServer;

async function findForm(): Promise<HTMLElement> {
  const region = await screen.findByRole("region", { name: "Attachments" });
  const form = region.querySelector("form");
  if (form === null) {
    throw new Error("the Attachments region holds no form");
  }
  return form;
}

function getField(form: HTMLElement, label: string): HTMLInputElement {
  return within(form).getByLabelText<HTMLInputElement>(label);
}

function type(field: HTMLInputElement, text: string): void {
  fireEvent.change(field, { target: { value: text } });
}

function getSave(form: HTMLElement): HTMLElement {
  return within(form).getByRole("button", { name: "Save" });
}

/** The ids an element's description names that no element in the page holds. */
function listMissingDescriptions(element: HTMLElement): string[] {
  const ids = element.getAttribute("aria-describedby")?.split(" ") ?? [];
  return ids.filter((id) => document.getElementById(id) === null);
}

beforeEach(() => {
  server = stubSettingsServer();
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the attachment limits form", () => {
  it("shows the four stored limits with Save in view and off", async () => {
    mountInstance(InstanceSectionIds.DATA);
    const form = await findForm();

    const values = [
      "Files one reviewer may attach",
      "Total size one reviewer may attach",
      "Counted over",
      "Largest image or video shown",
    ].map((label) => getField(form, label).value);
    expect(values).toEqual(["10", "30", "10", "100"]);
    expect(getSave(form).getAttribute("aria-disabled")).toBe("true");
  });

  it("saves all four limits together, with no passphrase", async () => {
    server.passphraseOn = true;
    mountInstance(InstanceSectionIds.DATA);
    const form = await findForm();

    type(getField(form, "Files one reviewer may attach"), "5");
    type(getField(form, "Largest image or video shown"), "50");
    fireEvent.click(getSave(form));

    await within(form).findByText("Saved");
    expect(
      screen.queryByRole("dialog", {
        name: "Enter the host passphrase to save",
      }),
    ).toBeNull();
    expect(listSaves(server, ATTACHMENTS_PATH)).toEqual([
      expect.objectContaining({
        body: {
          value: {
            quotaFiles: 5,
            quotaMb: 30,
            quotaWindowMinutes: 10,
            mediaMaxMb: 50,
          },
          readRevision: "12",
        },
        passphrase: undefined,
      }),
    ]);
    await waitFor(() => {
      expect(document.activeElement).toBe(
        getField(form, "Files one reviewer may attach"),
      );
    });
  });

  it("says each field's rule and keeps Save off while one is broken", async () => {
    mountInstance(InstanceSectionIds.DATA);
    const form = await findForm();
    const megabytes = getField(form, "Total size one reviewer may attach");
    const files = getField(form, "Files one reviewer may attach");

    type(megabytes, "9");
    type(files, "0");

    expect(megabytes.getAttribute("aria-invalid")).toBe("true");
    expect(form.textContent).toContain("Enter a whole number, 10 or more.");
    expect(form.textContent).toContain("Enter a whole number, 1 or more.");
    expect(getSave(form).getAttribute("aria-disabled")).toBe("true");
    fireEvent.submit(form);
    expect(listSaves(server, ATTACHMENTS_PATH)).toEqual([]);
  });

  it("puts the stored limits back on Cancel", async () => {
    mountInstance(InstanceSectionIds.DATA);
    const form = await findForm();
    const window = getField(form, "Counted over");

    type(window, "60");
    fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));

    expect(window.value).toBe("10");
    expect(getSave(form).getAttribute("aria-disabled")).toBe("true");
  });

  it("says the server's refusal and keeps the typed limits", async () => {
    server.dataSave = () => refuse("attachment-limits-invalid", 400);
    mountInstance(InstanceSectionIds.DATA);
    const form = await findForm();
    const files = getField(form, "Files one reviewer may attach");

    type(files, "5");
    fireEvent.click(getSave(form));

    expect(
      await within(form).findByText(
        "The attachment limits were not saved. Each must be a whole number above 0, and the megabytes per window at least 10.",
      ),
    ).toBeTruthy();
    expect(files.value).toBe("5");
  });

  it("names both values on a stale refusal, every field still described", async () => {
    server.dataSave = () => refuse("setting-changed-since-read", 409);
    mountInstance(InstanceSectionIds.DATA);
    const form = await findForm();
    const files = getField(form, "Files one reviewer may attach");

    type(files, "5");
    server.attachments = { ...server.attachments, quotaFiles: 20 };
    server.revision += 1;
    fireEvent.click(getSave(form));

    const notice = await within(form).findByRole("group", {
      name: "Not saved: the value changed while you were editing",
    });
    expect(notice.textContent).toContain("20 files");
    expect(notice.textContent).toContain("5 files");
    expect(files.value).toBe("5");
    expect(listMissingDescriptions(files)).toEqual([]);
  });
});
