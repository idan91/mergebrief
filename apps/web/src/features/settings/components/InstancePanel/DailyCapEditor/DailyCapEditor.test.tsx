// @vitest-environment jsdom
// The daily cap's row through the Instance panel that mounts it: the real
// save and its dialogs, over a stubbed server.
import {
  fireEvent,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { encodeSettingsPassphrase } from "contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import {
  hasUnsavedComposerText,
  shouldPromptOnLeave,
  useUnsavedComposerText,
} from "@web/hooks/useUnsavedComposerGuard";
import { InstanceSectionIds } from "../../../types";
import {
  DAILY_CAP_PATH,
  countReads,
  listSaves,
  mountInstance,
  refuse,
  stubSettingsServer,
  type StubSettingsServer,
} from "../value-save/test-utils";

const RULE = "Enter a whole number, 1 or more.";
let server: StubSettingsServer;

async function findCapField(): Promise<HTMLInputElement> {
  return screen.findByLabelText<HTMLInputElement>("Daily cap");
}

function getUnlimitedBox(): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>("No daily cap");
}

function typeCap(field: HTMLInputElement, text: string): void {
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

/** Types the host passphrase into its dialog and saves. */
async function enterPassphrase(passphrase: string): Promise<void> {
  const dialog = await screen.findByRole("dialog", {
    name: "Enter the host passphrase to save",
  });
  const field = within(dialog).getByLabelText("Host passphrase");
  fireEvent.change(field, { target: { value: passphrase } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
}

/** Another Operator saves `cap` after the page read the config. */
function saveElsewhere(cap: number | "unlimited"): void {
  server.cap = cap;
  server.revision += 1;
}

/** The next save is refused as stale, as the server would refuse it. */
function refuseNextSaveAsStale(): void {
  server.capSave = () => {
    server.capSave = undefined;
    return refuse("setting-changed-since-read", 409);
  };
}

/** Holds the next save until the test answers it; returns the answer. */
function holdNextSave(): (response: Response) => void {
  let answer: (response: Response) => void = () => undefined;
  server.capSave = () =>
    new Promise<Response>((resolve) => {
      answer = resolve;
    });
  return (response) => {
    answer(response);
  };
}

/** Types `text`, saves, and waits until the save is on the wire. */
async function sendCap(field: HTMLInputElement, text: string): Promise<void> {
  typeCap(field, text);
  clickSave();
  await waitFor(() => {
    expect(listSaves(server, DAILY_CAP_PATH)).toHaveLength(1);
  });
}

beforeEach(() => {
  server = stubSettingsServer();
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(async () => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
  // A same-tab click's leave clearance ends with its task.
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
});

/** Saves a typed cap on an old sign-in with the window blocked, and answers the same-tab link. */
async function findSameTabSignIn(): Promise<HTMLElement> {
  vi.stubGlobal(
    "open",
    vi.fn<typeof window.open>(() => null),
  );
  mountInstance(InstanceSectionIds.OVERVIEW, 42);
  typeCap(await findCapField(), "60");
  clickSave();
  fireEvent.click(
    await screen.findByRole("button", { name: "Continue with GitHub" }),
  );
  return screen.findByRole("link", { name: "Sign in in this tab" });
}

describe("the daily cap's same-tab sign-in", () => {
  it("leaves without a prompt that would repeat the dialog", async () => {
    const link = await findSameTabSignIn();
    expect(shouldPromptOnLeave()).toBe(true);

    fireEvent.click(link);

    expect(shouldPromptOnLeave()).toBe(false);
  });

  it("still asks before leaving with another row's text unsaved", async () => {
    renderHook(() => {
      useUnsavedComposerText("other-row", true);
    });
    const link = await findSameTabSignIn();

    fireEvent.click(link);

    expect(shouldPromptOnLeave()).toBe(true);
  });
});

describe("the daily cap's row", () => {
  it("shows the saved cap in a field named and described by its row", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();

    const described = (field.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent);
    expect(field.value).toBe("50");
    expect(described).toEqual([
      "runs a day",
      "The most runs this instance starts on one UTC day, across every repository.",
      "",
    ]);
    expect(getUnlimitedBox().checked).toBe(false);
  });

  it("stands in for the read-only row and names the config line left behind", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();

    const row = field.closest("form");
    expect(screen.queryByText("Daily cap", { selector: "dt" })).toBeNull();
    expect(row?.textContent).toContain(
      "Remove spend.maxGenerationsPerDay from the config file. That line is no longer read.",
    );
    expect(screen.queryByText("Database")).toBeNull();
  });

  it("offers nothing to save until the cap is edited", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();

    typeCap(field, "60");

    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("puts the saved cap back on Cancel and lands on the field", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "60");

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(field.value).toBe("50");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
    expect(listSaves(server, DAILY_CAP_PATH)).toEqual([]);
  });

  it("saves the cap with the read's revision and says Saved", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "40");

    clickSave();

    const saved = await screen.findByText("Saved");
    expect(saved.getAttribute("role")).toBe("status");
    expect(listSaves(server, DAILY_CAP_PATH).map((sent) => sent.body)).toEqual([
      { value: 40, readRevision: "12" },
    ]);
    expect(field.value).toBe("40");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
  });

  it("saves from Enter in the field", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "40");

    fireEvent.submit(field);

    await screen.findByText("Saved");
    expect(listSaves(server, DAILY_CAP_PATH)).toHaveLength(1);
  });

  it("names the revision the last save answered on the next save", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "40");
    clickSave();
    await screen.findByText("Saved");

    typeCap(field, "30");
    expect(screen.queryByText("Saved")).toBeNull();
    clickSave();

    await screen.findByText("Saved");
    expect(listSaves(server, DAILY_CAP_PATH).map((sent) => sent.body)).toEqual([
      { value: 40, readRevision: "12" },
      { value: 30, readRevision: "13" },
    ]);
  });

  it("asks for today's count again once a cap is saved", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    await screen.findByRole("heading", { name: "Daily runs" });
    const readsBefore = countReads(server, "/api/spend");
    typeCap(field, "40");

    clickSave();

    await waitFor(() => {
      expect(countReads(server, "/api/spend")).toBeGreaterThan(readsBefore);
    });
  });

  it.each(["0", "", "1.5", "ten"])(
    "holds Save and says the rule for a cap of %j",
    async (text) => {
      mountInstance(InstanceSectionIds.OVERVIEW);
      const field = await findCapField();

      typeCap(field, text);

      const save = screen.getByRole("button", { name: "Save" });
      expect(save.getAttribute("aria-disabled")).toBe("true");
      expect(field.getAttribute("aria-invalid")).toBe("true");
      const alert = screen.getByText(RULE);
      expect(alert.getAttribute("role")).toBe("alert");
      expect(field.getAttribute("aria-describedby")).toContain(alert.id);
      fireEvent.click(save);
      expect(listSaves(server, DAILY_CAP_PATH)).toEqual([]);
    },
  );

  it("lifts the cap from the box, keeping the number in a field that is off", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    const box = getUnlimitedBox();

    fireEvent.click(box);

    expect(field.disabled).toBe(true);
    expect(field.value).toBe("50");
    clickSave();
    await screen.findByText("Saved");
    expect(listSaves(server, DAILY_CAP_PATH).map((sent) => sent.body)).toEqual([
      { value: "unlimited", readRevision: "12" },
    ]);
    await waitFor(() => {
      expect(document.activeElement).toBe(box);
    });
  });

  it("is clean again when the box is ticked and unticked", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    await findCapField();
    const box = getUnlimitedBox();

    fireEvent.click(box);
    fireEvent.click(box);

    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("shows no cap as a ticked box and asks for a number to cap it", async () => {
    server.cap = "unlimited";
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    const box = getUnlimitedBox();
    expect(box.checked).toBe(true);
    expect(field.disabled).toBe(true);

    fireEvent.click(box);

    expect(field.disabled).toBe(false);
    expect(screen.getByText(RULE)).toBeTruthy();
    typeCap(field, "25");
    clickSave();
    await screen.findByText("Saved");
    expect(listSaves(server, DAILY_CAP_PATH).map((sent) => sent.body)).toEqual([
      { value: 25, readRevision: "12" },
    ]);
  });

  it("keeps the draft and the Save when the save fails, saying why", async () => {
    server.capSave = () => refuse("internal-error", 500);
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "40");

    clickSave();

    const alert = await screen.findByText(
      "MergeBrief could not confirm this was saved. Your value is still in the field, so you can save it again.",
    );
    expect(alert.getAttribute("role")).toBe("alert");
    expect(field.value).toBe("40");
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("clears the failure once the cap is edited again", async () => {
    server.capSave = () => refuse("operator-only", 403);
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "40");
    clickSave();
    const problem =
      "Only an operator of this instance can change this setting. Nothing was saved.";
    await screen.findByText(problem);

    typeCap(field, "41");

    expect(screen.queryByText(problem)).toBeNull();
  });

  it("keeps the draft when the sub-tab changes and comes back", async () => {
    const view = mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "60");

    view.showSection(InstanceSectionIds.DATA);
    view.showSection(InstanceSectionIds.OVERVIEW);

    expect((await findCapField()).value).toBe("60");
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("arms the page's leave warning while it holds a draft", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    expect(hasUnsavedComposerText()).toBe(false);

    typeCap(field, "60");
    await waitFor(() => {
      expect(hasUnsavedComposerText()).toBe(true);
    });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(hasUnsavedComposerText()).toBe(false);
    });
  });

  it("falls back to the read-only row for a cap it cannot read", async () => {
    server.cap = 50;
    const view = mountInstance(InstanceSectionIds.OVERVIEW);
    await findCapField();

    Object.assign(server, { cap: "plenty" });
    await view.rereadConfig();

    const term = await screen.findByText("Daily cap", { selector: "dt" });
    expect(term.parentElement?.textContent).toContain("plenty");
    expect(screen.queryByLabelText("Daily cap")).toBeNull();
  });
});

describe("the daily cap's row when the config is read again", () => {
  it("follows the read while nothing is typed", async () => {
    const view = mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();

    saveElsewhere(45);
    await view.rereadConfig();

    await waitFor(() => {
      expect(field.value).toBe("45");
    });
  });

  it("keeps a draft through the read and saves on its first revision", async () => {
    const view = mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "60");

    saveElsewhere(45);
    await view.rereadConfig();
    expect(field.value).toBe("60");
    refuseNextSaveAsStale();
    clickSave();

    await findStaleNotice();
    expect(listSaves(server, DAILY_CAP_PATH).map((sent) => sent.body)).toEqual([
      { value: 60, readRevision: "12" },
    ]);
  });
});

describe("the daily cap's row when the cap changed while it was edited", () => {
  async function meetStaleRefusal(): Promise<HTMLInputElement> {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "60");
    saveElsewhere(45);
    refuseNextSaveAsStale();
    clickSave();
    await findStaleNotice();
    return field;
  }

  it("names both caps in place of the Save, and takes focus", async () => {
    const field = await meetStaleRefusal();

    const notice = await findStaleNotice();
    expect(notice.textContent).toContain(
      "The saved value is now 45. The field still holds 60.",
    );
    expect(notice.getAttribute("aria-describedby")).toBe(
      within(notice).getByText(
        "The saved value is now 45. The field still holds 60.",
      ).id,
    );
    expect(document.activeElement).toBe(notice);
    expect(field.value).toBe("60");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("asks for today's count again, since its cap moved", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    await screen.findByRole("heading", { name: "Daily runs" });
    typeCap(field, "60");
    saveElsewhere(45);
    refuseNextSaveAsStale();

    clickSave();

    await findStaleNotice();
    expect(await screen.findByText("3 of its 45")).toBeTruthy();
  });

  it("puts the stored cap in the field on Keep and lands there", async () => {
    const field = await meetStaleRefusal();

    fireEvent.click(screen.getByRole("button", { name: "Keep 45" }));

    expect(screen.queryByRole("group")).toBeNull();
    expect(field.value).toBe("45");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
    expect(listSaves(server, DAILY_CAP_PATH)).toHaveLength(1);
  });

  it("leaves the Operator's cap to save on Review, on the fresh revision", async () => {
    const field = await meetStaleRefusal();

    fireEvent.click(screen.getByRole("button", { name: "Review my 60" }));

    expect(field.value).toBe("60");
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
    clickSave();
    await screen.findByText("Saved");
    expect(listSaves(server, DAILY_CAP_PATH).map((sent) => sent.body)).toEqual([
      { value: 60, readRevision: "12" },
      { value: 60, readRevision: "13" },
    ]);
  });

  it("does not save from Enter while the two choices are open", async () => {
    const field = await meetStaleRefusal();

    fireEvent.submit(field);

    expect(listSaves(server, DAILY_CAP_PATH)).toHaveLength(1);
    expect(await findStaleNotice()).toBeTruthy();
  });

  it("is simply clean when the stored cap is the one in the field", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "60");
    saveElsewhere(60);
    refuseNextSaveAsStale();

    clickSave();

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    });
    expect(screen.queryByRole("group")).toBeNull();
    expect(field.value).toBe("60");
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
  });

  it("says the cap changed when the config cannot be read again", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "60");
    refuseNextSaveAsStale();
    server.configFails = true;

    clickSave();

    const alert = await screen.findByText(
      "This setting changed since the page read it. Reload to see its current value, then try again.",
    );
    expect(alert.getAttribute("role")).toBe("alert");
    expect(field.value).toBe("60");
    expect(screen.queryByRole("group")).toBeNull();
  });
});

describe("the daily cap's row on an instance with a host passphrase", () => {
  beforeEach(() => {
    server.passphraseOn = true;
  });

  it("asks for the passphrase before raising the cap, naming the change", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "60");

    clickSave();

    const dialog = await screen.findByRole("dialog", {
      name: "Enter the host passphrase to save",
    });
    expect(dialog.textContent).toContain("Daily cap from 50 to 60");
    expect(listSaves(server, DAILY_CAP_PATH)).toEqual([]);
    await enterPassphrase("correct horse");
    await screen.findByText("Saved");
    expect(
      listSaves(server, DAILY_CAP_PATH).map((sent) => sent.passphrase),
    ).toEqual([encodeSettingsPassphrase("correct horse")]);
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
  });

  it("asks for the passphrase before lifting the cap", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    await findCapField();
    fireEvent.click(getUnlimitedBox());

    clickSave();

    const dialog = await screen.findByRole("dialog", {
      name: "Enter the host passphrase to save",
    });
    expect(dialog.textContent).toContain("Daily cap from 50 to no cap");
  });

  it("lowers the cap with no passphrase", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "40");

    clickSave();

    await screen.findByText("Saved");
    expect(
      screen.queryByRole("dialog", {
        name: "Enter the host passphrase to save",
      }),
    ).toBeNull();
    expect(
      listSaves(server, DAILY_CAP_PATH).map((sent) => sent.passphrase),
    ).toEqual([undefined]);
  });

  it("returns to Save when the passphrase dialog is cancelled, draft kept", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "60");
    clickSave();
    const dialog = await screen.findByRole("dialog", {
      name: "Enter the host passphrase to save",
    });

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(field.value).toBe("60");
    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Save" }),
      );
    });
    expect(listSaves(server, DAILY_CAP_PATH)).toEqual([]);
  });

  it("says raising is locked when too many passphrases were wrong", async () => {
    server.capSave = () => refuse("settings-passphrase-locked", 429);
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    typeCap(field, "60");
    clickSave();

    await enterPassphrase("correct horse");

    expect(
      await screen.findByText(
        "Too many wrong passphrases, so nothing was saved. Raising the cap is locked for 15 minutes. Lowering it still works.",
      ),
    ).toBeTruthy();
    expect(field.value).toBe("60");
  });
});

describe("the daily cap's row while its save is out", () => {
  it("keeps Cancel off until the save lands, then says Saved", async () => {
    const answer = holdNextSave();
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    await sendCap(field, "40");
    const cancel = screen.getByRole("button", { name: "Cancel" });

    fireEvent.click(cancel);

    expect(cancel.getAttribute("aria-disabled")).toBe("true");
    expect(field.value).toBe("40");
    answer(Response.json({ revision: "13", value: 40 }));
    await screen.findByText("Saved");
    expect(field.value).toBe("40");
  });

  it("keeps Cancel off until the save fails, then lets it work", async () => {
    const answer = holdNextSave();
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    await sendCap(field, "40");

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    answer(refuse("internal-error", 500));

    await screen.findByText(
      "MergeBrief could not confirm this was saved. Your value is still in the field, so you can save it again.",
    );
    expect(field.value).toBe("40");
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel.getAttribute("aria-disabled")).not.toBe("true");
    fireEvent.click(cancel);
    expect(field.value).toBe("50");
  });

  it("keeps a cap typed while the save was out, to save next", async () => {
    const answer = holdNextSave();
    mountInstance(InstanceSectionIds.OVERVIEW);
    const field = await findCapField();
    await sendCap(field, "40");

    typeCap(field, "45");
    answer(Response.json({ revision: "13", value: 40 }));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Save" }).getAttribute("aria-busy"),
      ).not.toBe("true");
    });
    expect(field.value).toBe("45");
    server.capSave = undefined;
    clickSave();
    await screen.findByText("Saved");
    expect(listSaves(server, DAILY_CAP_PATH).map((sent) => sent.body)).toEqual([
      { value: 40, readRevision: "12" },
      { value: 45, readRevision: "13" },
    ]);
  });
});
