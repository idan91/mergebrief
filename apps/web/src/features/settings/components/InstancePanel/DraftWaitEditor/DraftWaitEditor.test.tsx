// @vitest-environment jsdom
// The draft wait's row through the Instance panel that mounts it: the real
// save over a stubbed server.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { hasUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import { InstanceSectionIds } from "../../../types";
import {
  DRAFT_WAIT_PATH,
  listSaves,
  mountInstance,
  refuse,
  stubSettingsServer,
  type StubSettingsServer,
} from "../value-save/test-utils";

const RULE = "Enter a number of seconds above 0, or leave the field empty.";
let server: StubSettingsServer;

async function findWaitField(): Promise<HTMLInputElement> {
  return screen.findByLabelText<HTMLInputElement>("Draft wait");
}

function typeWait(field: HTMLInputElement, text: string): void {
  fireEvent.change(field, { target: { value: text } });
}

function clickSave(): void {
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}

async function findStaleNotice(): Promise<HTMLElement> {
  return screen.findByRole("group", {
    name: "Not saved: the value changed while you were editing",
  });
}

/** Another Operator saves `wait` after the page read the config. */
function saveElsewhere(wait: number | null): void {
  server.wait = wait;
  server.revision += 1;
}

/** The next save is refused as stale, as the server would refuse it. */
function refuseNextSaveAsStale(): void {
  server.waitSave = () => {
    server.waitSave = undefined;
    return refuse("setting-changed-since-read", 409);
  };
}

beforeEach(() => {
  server = stubSettingsServer();
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the draft wait's row", () => {
  it("shows an instance with no wait as an empty field, described by its row", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();

    const described = (field.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent);
    expect(field.value).toBe("");
    expect(field.getAttribute("inputmode")).toBe("decimal");
    expect(described).toEqual([
      "seconds",
      "How long a draft pull request waits after a push before it is briefed again. Leave empty for no extra wait.",
      "",
    ]);
  });

  it("sits after the trigger conditions form in its group", async () => {
    server.triggersListed = true;
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();

    const conditions = screen.getByRole("form", { name: "Trigger conditions" });
    expect(
      conditions.compareDocumentPosition(field) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen.queryByText("Draft wait (seconds)", { selector: "dt" }),
    ).toBeNull();
  });

  it("shows the saved wait", async () => {
    server.wait = 90;
    mountInstance(InstanceSectionIds.GENERATION);

    expect((await findWaitField()).value).toBe("90");
  });

  it("offers nothing to save until the wait is edited", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();

    typeWait(field, "30");

    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("puts the saved wait back on Cancel and lands on the field", async () => {
    server.wait = 90;
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();
    typeWait(field, "30");

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(field.value).toBe("90");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
    expect(listSaves(server, DRAFT_WAIT_PATH)).toEqual([]);
  });

  it("saves the wait with the read's revision and says Saved", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();
    typeWait(field, "30");

    clickSave();

    const saved = await screen.findByText("Saved");
    expect(saved.getAttribute("role")).toBe("status");
    expect(listSaves(server, DRAFT_WAIT_PATH).map((sent) => sent.body)).toEqual(
      [{ value: 30, readRevision: "12" }],
    );
    expect(field.value).toBe("30");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
  });

  it("saves a part of a second", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();
    typeWait(field, "0.5");

    clickSave();

    await screen.findByText("Saved");
    expect(listSaves(server, DRAFT_WAIT_PATH).map((sent) => sent.body)).toEqual(
      [{ value: 0.5, readRevision: "12" }],
    );
  });

  it("turns the wait off from an emptied field, then names the new revision", async () => {
    server.wait = 90;
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();
    typeWait(field, "");
    clickSave();
    await screen.findByText("Saved");

    typeWait(field, "45");
    expect(screen.queryByText("Saved")).toBeNull();
    clickSave();

    await screen.findByText("Saved");
    expect(listSaves(server, DRAFT_WAIT_PATH).map((sent) => sent.body)).toEqual(
      [
        { value: null, readRevision: "12" },
        { value: 45, readRevision: "13" },
      ],
    );
  });

  it("never asks for the host passphrase", async () => {
    server.passphraseOn = true;
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();
    typeWait(field, "30");

    clickSave();

    await screen.findByText("Saved");
    expect(
      listSaves(server, DRAFT_WAIT_PATH).map((sent) => sent.passphrase),
    ).toEqual([undefined]);
  });

  it.each(["0", "-5", "ten", "1e3"])(
    "holds Save and says the rule for a wait of %j",
    async (text) => {
      mountInstance(InstanceSectionIds.GENERATION);
      const field = await findWaitField();

      typeWait(field, text);

      const save = screen.getByRole("button", { name: "Save" });
      expect(save.getAttribute("aria-disabled")).toBe("true");
      expect(field.getAttribute("aria-invalid")).toBe("true");
      const alert = screen.getByText(RULE);
      expect(alert.getAttribute("role")).toBe("alert");
      expect(field.getAttribute("aria-describedby")).toContain(alert.id);
      fireEvent.click(save);
      expect(listSaves(server, DRAFT_WAIT_PATH)).toEqual([]);
    },
  );

  it("keeps the draft and the Save when the save fails, saying why", async () => {
    server.waitSave = () => refuse("internal-error", 500);
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();
    typeWait(field, "30");

    clickSave();

    const alert = await screen.findByText(
      "MergeBrief could not confirm this was saved. Your value is still in the field, so you can save it again.",
    );
    expect(alert.getAttribute("role")).toBe("alert");
    expect(field.value).toBe("30");
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("keeps the draft when the sub-tab changes and comes back", async () => {
    const view = mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();
    typeWait(field, "30");

    view.showSection(InstanceSectionIds.OVERVIEW);
    view.showSection(InstanceSectionIds.GENERATION);

    expect((await findWaitField()).value).toBe("30");
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("arms the page's leave warning while it holds a draft", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();
    expect(hasUnsavedComposerText()).toBe(false);

    typeWait(field, "30");
    await waitFor(() => {
      expect(hasUnsavedComposerText()).toBe(true);
    });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(hasUnsavedComposerText()).toBe(false);
    });
  });

  it("follows a fresh read while clean and keeps a draft through one", async () => {
    const view = mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();

    saveElsewhere(20);
    await view.rereadConfig();
    await waitFor(() => {
      expect(field.value).toBe("20");
    });

    typeWait(field, "30");
    saveElsewhere(25);
    await view.rereadConfig();
    expect(field.value).toBe("30");
  });
});

describe("the draft wait's row when the wait changed while it was edited", () => {
  async function meetStaleRefusal(): Promise<HTMLInputElement> {
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();
    typeWait(field, "30");
    saveElsewhere(1);
    refuseNextSaveAsStale();
    clickSave();
    await findStaleNotice();
    return field;
  }

  it("names both waits in words in place of the Save, and takes focus", async () => {
    const field = await meetStaleRefusal();

    const notice = await findStaleNotice();
    expect(notice.textContent).toContain(
      "The saved value is now 1 second. The field still holds 30 seconds.",
    );
    expect(document.activeElement).toBe(notice);
    expect(field.value).toBe("30");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("puts the stored wait in the field on Keep and lands there", async () => {
    const field = await meetStaleRefusal();

    fireEvent.click(screen.getByRole("button", { name: "Keep 1 second" }));

    expect(screen.queryByRole("group")).toBeNull();
    expect(field.value).toBe("1");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
  });

  it("leaves the Operator's wait to save on Review, on the fresh revision", async () => {
    const field = await meetStaleRefusal();

    fireEvent.click(
      screen.getByRole("button", { name: "Review my 30 seconds" }),
    );

    expect(field.value).toBe("30");
    clickSave();
    await screen.findByText("Saved");
    expect(listSaves(server, DRAFT_WAIT_PATH).map((sent) => sent.body)).toEqual(
      [
        { value: 30, readRevision: "12" },
        { value: 30, readRevision: "13" },
      ],
    );
  });

  it("says no wait in words when the other Operator turned it off", async () => {
    server.wait = 90;
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await findWaitField();
    typeWait(field, "30");
    saveElsewhere(null);
    refuseNextSaveAsStale();

    clickSave();

    const notice = await findStaleNotice();
    expect(notice.textContent).toContain(
      "The saved value is now no wait. The field still holds 30 seconds.",
    );
    expect(screen.getByRole("button", { name: "Keep no wait" })).toBeTruthy();
  });
});

describe("the draft wait's row after the daily cap is saved", () => {
  it("still names the revision its own wait was read at", async () => {
    const view = mountInstance(InstanceSectionIds.OVERVIEW);
    const cap = await screen.findByLabelText<HTMLInputElement>("Daily cap");
    // Another Operator sets a wait, and the page cannot read it after its own save.
    saveElsewhere(60);
    server.configFails = true;
    fireEvent.change(cap, { target: { value: "40" } });
    clickSave();
    await screen.findByText("Saved");

    view.showSection(InstanceSectionIds.GENERATION);
    typeWait(await findWaitField(), "30");
    clickSave();

    await waitFor(() => {
      expect(listSaves(server, DRAFT_WAIT_PATH)).toHaveLength(1);
    });
    expect(listSaves(server, DRAFT_WAIT_PATH)[0]?.body).toEqual({
      value: 30,
      readRevision: "12",
    });
  });
});
