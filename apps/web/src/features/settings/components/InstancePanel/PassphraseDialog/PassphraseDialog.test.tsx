// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  PassphraseProblems,
  SaveFlowKinds,
  type HeldChange,
  type PassphraseFlow,
} from "../setting-save/types";
import { PassphraseDialog } from ".";

const CHANGE: HeldChange = {
  summary: "Let cara sign in",
  needsPassphrase: true,
  run: () => Promise.resolve(),
  onFailed: () => {},
  opener: undefined,
  guardIds: ["flow"],
};

const ASKED: PassphraseFlow = {
  kind: SaveFlowKinds.PASSPHRASE,
  change: CHANGE,
  madeBy: { id: "4012345" },
};

function renderDialog(flow: PassphraseFlow | undefined) {
  const onSubmit = vi.fn<(passphrase: string) => void>();
  const onCancel = vi.fn<() => void>();
  const view = render(
    <PassphraseDialog flow={flow} onCancel={onCancel} onSubmit={onSubmit} />,
  );
  function showFlow(next: PassphraseFlow | undefined): void {
    view.rerender(
      <PassphraseDialog flow={next} onCancel={onCancel} onSubmit={onSubmit} />,
    );
  }
  return { onSubmit, onCancel, showFlow };
}

function readField(): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>("Host passphrase");
}

function readForm(): HTMLFormElement {
  const form = readField().form;
  if (form === null) {
    throw new Error("the field sits in no form");
  }
  return form;
}

describe("PassphraseDialog", () => {
  it("stays closed while no change waits on the passphrase", () => {
    renderDialog(undefined);

    const dialog = screen.getByRole("dialog", { hidden: true });
    expect(dialog.closest("[data-state]")?.getAttribute("data-state")).toBe(
      "closed",
    );
    expect(dialog.textContent).toBe("");
  });

  it("names the change and lands focus on the field", () => {
    renderDialog(ASKED);

    const dialog = screen.getByRole("dialog", {
      name: "Enter the host passphrase to save",
    });
    expect(dialog.textContent).toContain(
      "This instance's server sets a host passphrase. A change like this one needs it.",
    );
    expect(dialog.textContent).toContain("Let cara sign in");
    expect(dialog.textContent).toContain(
      "Sent with this save. Never stored in the browser.",
    );
    const field = readField();
    expect(field.type).toBe("password");
    expect(field.autocomplete).toBe("off");
    expect(document.activeElement).toBe(field);
  });

  it("holds an empty alert under the field before any problem", () => {
    renderDialog(ASKED);

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("");
    expect(readField().getAttribute("aria-describedby")).toContain(alert.id);
    expect(readField().getAttribute("aria-invalid")).toBeNull();
  });

  it("sends nothing for an empty passphrase and says why", () => {
    const { onSubmit } = renderDialog(ASKED);

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(
      "Enter the host passphrase.",
    );
    expect(readField().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(readField());
  });

  it("saves what was typed when its form is submitted, as Enter does", () => {
    const { onSubmit } = renderDialog(ASKED);
    const save = screen.getByRole("button", { name: "Save" });

    fireEvent.change(readField(), { target: { value: "correct horse" } });
    fireEvent.submit(readForm());

    expect(readForm().contains(save)).toBe(true);
    expect(save.getAttribute("type")).toBe("submit");
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith("correct horse");
  });

  it("opens on a wrong passphrase with the field empty and the error read", () => {
    renderDialog({ ...ASKED, problem: PassphraseProblems.WRONG });

    expect(screen.getByRole("alert").textContent).toBe(
      "That passphrase is wrong. Check it and try again.",
    );
    expect(readField().value).toBe("");
    expect(readField().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(readField());

    fireEvent.change(readField(), { target: { value: "c" } });

    expect(screen.getByRole("alert").textContent).toBe("");
    expect(readField().getAttribute("aria-invalid")).toBeNull();
  });

  it("starts empty each time it opens", () => {
    const { showFlow } = renderDialog(ASKED);
    fireEvent.change(readField(), { target: { value: "not it" } });

    showFlow(undefined);
    showFlow({ ...ASKED, problem: PassphraseProblems.WRONG });

    expect(readField().value).toBe("");
  });

  it("drops the change on Cancel and Escape", () => {
    const { onCancel, onSubmit } = renderDialog(ASKED);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("returns focus to the control that asked when it closes", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    const flow = { ...ASKED, change: { ...CHANGE, opener } };
    const { showFlow } = renderDialog(flow);

    showFlow(undefined);
    await Promise.resolve();

    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
