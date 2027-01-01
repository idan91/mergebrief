// @vitest-environment jsdom
// The trigger conditions form through the Instance panel that mounts it: the
// real save over a stubbed server.
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hasUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds, TriggerViews } from "../../../types";
import {
  TRIGGER_CONDITIONS_PATH,
  listSaves,
  mountInstance,
  refuse,
  stubSettingsServer,
  type StubSettingsServer,
} from "../value-save/test-utils";
import { readStoredTriggerView, writeStoredTriggerView } from "./view-storage";

const SAVED_BLOCK = {
  readyForReview: "on",
  ci: "required",
  any: { labels: ["needs-brief"], titleKeywords: ["[brief]"] },
};
let server: StubSettingsServer;

async function findForm(): Promise<HTMLElement> {
  const form = await screen.findByRole("form", { name: "Trigger conditions" });
  await within(form).findByRole("group", { name: "Out of draft" });
  return form;
}

function findPlacement(
  form: HTMLElement,
  row: string,
  placement: string,
): HTMLInputElement {
  const group = within(form).getByRole("group", { name: row });
  return within(group).getByRole<HTMLInputElement>("radio", {
    name: placement,
  });
}

function findView(form: HTMLElement, view: string): HTMLInputElement {
  const group = within(form).getByRole("group", { name: "View" });
  return within(group).getByRole<HTMLInputElement>("radio", { name: view });
}

function getSave(form: HTMLElement): HTMLElement {
  return within(form).getByRole("button", { name: "Save" });
}

function readReadsAs(form: HTMLElement): string {
  const label = within(form).getByRole("heading", { name: "Reads as:" });
  return label.parentElement?.textContent ?? "";
}

beforeEach(() => {
  server = stubSettingsServer();
  server.triggersListed = true;
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  window.localStorage.clear();
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the trigger conditions form", () => {
  it("draws the list until a view is chosen, then keeps the choice", async () => {
    const onTriggerViewChange = vi.fn();
    mountInstance(InstanceSectionIds.GENERATION, 1, { onTriggerViewChange });
    const form = await findForm();
    expect(findView(form, "List").checked).toBe(true);

    fireEvent.click(findView(form, "Flow"));

    expect(findView(form, "Flow").checked).toBe(true);
    expect(readStoredTriggerView()).toBe(TriggerViews.FLOW);
    expect(onTriggerViewChange).toHaveBeenCalledWith(TriggerViews.FLOW);
  });

  it("draws the view this browser last chose", async () => {
    writeStoredTriggerView(TriggerViews.FLOW);
    mountInstance(InstanceSectionIds.GENERATION);

    const form = await screen.findByRole("form", {
      name: "Trigger conditions",
    });

    await waitFor(() => {
      expect(findView(form, "Flow").checked).toBe(true);
    });
  });

  it("draws the view the address names over the stored one", async () => {
    writeStoredTriggerView(TriggerViews.FLOW);
    mountInstance(InstanceSectionIds.GENERATION, 1, {
      triggerView: TriggerViews.LIST,
    });

    const form = await findForm();

    expect(findView(form, "List").checked).toBe(true);
    expect(readStoredTriggerView()).toBe(TriggerViews.LIST);
  });

  it("remembers a view the address names as if it were chosen", async () => {
    mountInstance(InstanceSectionIds.GENERATION, 1, {
      triggerView: TriggerViews.FLOW,
    });
    await screen.findByRole("form", { name: "Trigger conditions" });
    cleanup();

    mountInstance(InstanceSectionIds.GENERATION);
    const form = await screen.findByRole("form", {
      name: "Trigger conditions",
    });

    await waitFor(() => {
      expect(findView(form, "Flow").checked).toBe(true);
    });
  });

  it("reads the saved block into its rows and reads it back as lines", async () => {
    server.triggers = SAVED_BLOCK;
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();

    expect(findPlacement(form, "Out of draft", "Required").checked).toBe(true);
    expect(findPlacement(form, "Labels", "One of").checked).toBe(true);
    expect(findPlacement(form, "Size", "Off").checked).toBe(true);
    expect(within(form).getByText("needs-brief")).toBeTruthy();
    expect(readReadsAs(form)).toBe(
      "Reads as:Brief a push when all of these are true:" +
        "The pull request is out of draftRequired CI has passed" +
        "At least one of these:It has the label needs-brief" +
        "Its title has the word [brief]",
    );
    expect(getSave(form).getAttribute("aria-disabled")).toBe("true");
  });

  it("saves a row set to Required as the whole block", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();
    expect(
      within(form).getByRole<HTMLInputElement>("radio", { name: "Every push" })
        .checked,
    ).toBe(true);

    fireEvent.click(findPlacement(form, "Out of draft", "Required"));
    expect(hasUnsavedComposerText()).toBe(true);
    fireEvent.click(getSave(form));

    await waitFor(() => {
      expect(within(form).getByText("Saved")).toBeTruthy();
    });
    expect(listSaves(server, TRIGGER_CONDITIONS_PATH)[0]?.body).toEqual({
      value: { readyForReview: "on" },
      readRevision: "12",
    });
    expect(
      within(form).getByRole<HTMLInputElement>("radio", {
        name: "When conditions pass",
      }).checked,
    ).toBe(true);
  });

  it("marks a row the save would refuse and keeps Save off", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();

    fireEvent.click(findPlacement(form, "Labels", "Required"));

    expect(within(form).getByText("Add at least one label.")).toBeTruthy();
    expect(
      within(form).queryByText(
        "Holds a push by the labels the pull request has or lacks.",
      ),
    ).toBe(null);
    expect(getSave(form).getAttribute("aria-disabled")).toBe("true");
  });

  it("adds a typed label from the row's editor", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();
    fireEvent.click(findPlacement(form, "Labels", "Required"));

    fireEvent.click(within(form).getByRole("button", { name: "Edit Labels" }));
    const field = await screen.findByRole("textbox", {
      name: "Include labels",
    });
    fireEvent.change(field, { target: { value: "urgent" } });
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.change(field, { target: { value: "urgent" } });
    fireEvent.keyDown(field, { key: "Enter" });

    expect(screen.getByText("urgent is already listed.").role).toBe("alert");
    expect(readReadsAs(form)).toContain("It has the label urgent");
    expect(getSave(form).getAttribute("aria-disabled")).not.toBe("true");
  });

  it("saves a label typed under Exclude, with no label under Include", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();
    fireEvent.click(findPlacement(form, "Labels", "Required"));
    fireEvent.click(within(form).getByRole("button", { name: "Edit Labels" }));

    const field = await screen.findByRole("textbox", {
      name: "Exclude labels",
    });
    fireEvent.change(field, { target: { value: "wip" } });
    fireEvent.keyDown(field, { key: "Enter" });

    expect(readReadsAs(form)).toContain("It does not have the label wip");
    fireEvent.click(getSave(form));
    await waitFor(() => {
      expect(listSaves(server, TRIGGER_CONDITIONS_PATH)).toHaveLength(1);
    });
    expect(listSaves(server, TRIGGER_CONDITIONS_PATH)[0]?.body).toEqual({
      value: { labels: { exclude: ["wip"] } },
      readRevision: "12",
    });
  });

  it("keeps a comma inside a typed label and adds it on Enter", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();
    fireEvent.click(findPlacement(form, "Labels", "Required"));
    fireEvent.click(within(form).getByRole("button", { name: "Edit Labels" }));
    const field = await screen.findByRole("textbox", {
      name: "Include labels",
    });

    fireEvent.change(field, { target: { value: "needs" } });
    const comma = fireEvent.keyDown(field, { key: "," });
    fireEvent.change(field, { target: { value: "needs, brief" } });
    fireEvent.keyDown(field, { key: "Enter" });

    expect(comma).toBe(true);
    expect(readReadsAs(form)).toContain("It has the label “needs, brief”");
  });

  it.each([
    ["while it composes", { isComposing: true }],
    ["when Safari has just ended the composition", { keyCode: 229 }],
  ])("leaves Enter to the input method %s", async (_when, key) => {
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();
    fireEvent.click(findPlacement(form, "Labels", "Required"));
    fireEvent.click(within(form).getByRole("button", { name: "Edit Labels" }));
    const field = await screen.findByRole("textbox", {
      name: "Include labels",
    });

    fireEvent.change(field, { target: { value: "にほん" } });
    fireEvent.keyDown(field, { key: "Enter", ...key });

    expect(field).toHaveProperty("value", "にほん");
  });

  it("refuses to save a size bound while its text is not a whole number", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();
    fireEvent.click(findPlacement(form, "Size", "Required"));
    fireEvent.click(within(form).getByRole("button", { name: "Edit Size" }));
    const measure = await screen.findByRole("group", {
      name: "Changed lines",
    });
    const field = within(measure).getByRole("textbox", { name: "At most" });

    for (const typed of ["1", "1,", "1,0", "1,00", "1,000"]) {
      fireEvent.change(field, { target: { value: typed } });
    }
    fireEvent.click(getSave(form));

    const sizeRow = within(form)
      .getByRole("group", { name: "Size" })
      .closest("li");
    expect(sizeRow?.textContent).toContain(
      "Enter a whole number of lines, or leave the field empty.",
    );
    expect(getSave(form).getAttribute("aria-disabled")).toBe("true");
    expect(listSaves(server, TRIGGER_CONDITIONS_PATH)).toHaveLength(0);

    fireEvent.change(field, { target: { value: "1000" } });
    fireEvent.click(getSave(form));

    await waitFor(() => {
      expect(listSaves(server, TRIGGER_CONDITIONS_PATH)).toHaveLength(1);
    });
    expect(listSaves(server, TRIGGER_CONDITIONS_PATH)[0]?.body).toEqual({
      value: { size: { changedLines: { max: 1000 } } },
      readRevision: "12",
    });
  });

  it("marks refused size text typed over a saved bound", async () => {
    server.triggers = { size: { changedLines: { max: 400 } } };
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();
    fireEvent.click(within(form).getByRole("button", { name: "Edit Size" }));
    const measure = await screen.findByRole("group", {
      name: "Changed lines",
    });
    const field = within(measure).getByRole("textbox", { name: "At most" });

    fireEvent.change(field, { target: { value: "400," } });

    const sizeRow = within(form)
      .getByRole("group", { name: "Size" })
      .closest("li");
    expect(sizeRow?.textContent).toContain(
      "Enter a whole number of lines, or leave the field empty.",
    );
    expect(hasUnsavedComposerText()).toBe(true);
    expect(getSave(form).getAttribute("aria-disabled")).toBe("true");

    fireEvent.change(field, { target: { value: "400" } });

    expect(hasUnsavedComposerText()).toBe(false);
  });

  it("keeps a row set while the save was out, to save next", async () => {
    let answer: (response: Response) => void = () => undefined;
    server.triggersSave = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();
    fireEvent.click(findPlacement(form, "Out of draft", "Required"));
    fireEvent.click(getSave(form));
    await waitFor(() => {
      expect(listSaves(server, TRIGGER_CONDITIONS_PATH)).toHaveLength(1);
    });

    fireEvent.click(findPlacement(form, "CI", "Required"));
    server.triggers = { readyForReview: "on" };
    server.revision = 13;
    answer(
      Response.json({
        revision: "13",
        value: { readyForReview: "on" },
        unreadable: false,
      }),
    );

    await waitFor(() => {
      expect(getSave(form).getAttribute("aria-busy")).not.toBe("true");
    });
    expect(findPlacement(form, "CI", "Required").checked).toBe(true);
    server.triggersSave = undefined;
    fireEvent.click(getSave(form));
    await waitFor(() => {
      expect(listSaves(server, TRIGGER_CONDITIONS_PATH)).toHaveLength(2);
    });
    expect(listSaves(server, TRIGGER_CONDITIONS_PATH)[1]?.body).toEqual({
      value: { readyForReview: "on", ci: "required" },
      readRevision: "13",
    });
  });

  it("keeps the rows under Every push until the save removes them", async () => {
    server.triggers = SAVED_BLOCK;
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();

    fireEvent.click(within(form).getByRole("radio", { name: "Every push" }));

    expect(findPlacement(form, "Out of draft", "Required").checked).toBe(true);
    expect(readReadsAs(form)).toBe(
      "Reads as:Brief every push. Saving this removes the conditions you set.",
    );
    expect(
      within(form).getByText(/Saving clears these conditions/).textContent,
    ).toContain(
      "Saving clears these conditions. Set a condition to use it again.",
    );
  });

  it("marks each line of the change in the sign-in dialog", async () => {
    server.triggers = SAVED_BLOCK;
    server.triggersSave = () => refuse("sign-in-too-old", 403);
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();

    fireEvent.click(findPlacement(form, "Review requested", "Required"));
    fireEvent.click(findPlacement(form, "CI", "One of"));
    fireEvent.click(findPlacement(form, "Title words", "Off"));
    fireEvent.click(getSave(form));

    const dialog = await screen.findByRole("dialog", {
      name: "Sign in again to save",
    });
    expect(within(dialog).getByText("Trigger conditions")).toBeTruthy();
    expect(dialog.textContent).toContain("NewA review has been requested");
    expect(dialog.textContent).toContain("ChangedRequired CI has passed");
    expect(dialog.textContent).toContain(
      "RemovedIts title has the word [brief]",
    );
  });

  it("says an unreadable block holds pushes and saves a new one over it", async () => {
    server.triggers = { paths: ["src/**"] };
    server.triggersUnreadable = true;
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();

    expect(
      within(form).getByText(
        "The saved trigger conditions cannot be read, so every push is being held. Set new conditions and save them to replace the saved ones.",
      ).role,
    ).toBe("status");
    fireEvent.click(within(form).getByRole("radio", { name: "Every push" }));
    fireEvent.click(getSave(form));

    await waitFor(() => {
      expect(listSaves(server, TRIGGER_CONDITIONS_PATH)).toHaveLength(1);
    });
    expect(listSaves(server, TRIGGER_CONDITIONS_PATH)[0]?.body).toEqual({
      value: "off",
      readRevision: "12",
    });
  });

  it("says why the server refused the block", async () => {
    server.triggersSave = () => refuse("trigger-conditions-invalid", 400);
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();

    fireEvent.click(findPlacement(form, "CI", "Required"));
    fireEvent.click(getSave(form));

    expect((await within(form).findByRole("alert")).textContent).toBe(
      "The server refused these conditions. Fix the condition marked, then save again.",
    );
  });

  it("puts both blocks to the Operator when the save is stale", async () => {
    server.triggersSave = () => {
      server.triggersSave = undefined;
      server.triggers = { reviewRequested: "on", ci: "required" };
      server.revision += 1;
      return refuse("setting-changed-since-read", 409);
    };
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findForm();

    fireEvent.click(findPlacement(form, "CI", "Required"));
    fireEvent.click(getSave(form));

    const notice = await within(form).findByRole("group", {
      name: "Not saved: the value changed while you were editing",
    });
    expect(notice.textContent).toContain(
      "The saved value is now 2 conditions. The field still holds 1 condition.",
    );
    fireEvent.click(
      within(notice).getByRole("button", { name: "Keep 2 conditions" }),
    );
    expect(findPlacement(form, "Review requested", "Required").checked).toBe(
      true,
    );
  });

  it("offers Retry when the block cannot be read", async () => {
    server.triggersFail = true;
    mountInstance(InstanceSectionIds.GENERATION);

    const form = await screen.findByRole("form", {
      name: "Trigger conditions",
    });
    const alert = await within(form).findByRole("alert");
    expect(alert.textContent).toContain(
      "The trigger conditions could not be read. Nothing has changed.",
    );
    expect(within(form).queryByRole("heading", { name: "Reads as:" })).toBe(
      null,
    );
    server.triggersFail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));

    await within(form).findByRole("group", { name: "Out of draft" });
  });
});
