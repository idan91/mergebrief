// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  SaveFlowKinds,
  SignInSetbacks,
  type HeldChange,
  type SignInFlow,
} from "../setting-save/types";
import { SignInDialog } from ".";

const NOW = Date.parse("2026-12-10T04:00:00.000Z");
const MINUTE_MS = 60_000;

const CHANGE: HeldChange = {
  summary: "Let cara sign in",
  run: () => Promise.resolve(),
  onFailed: () => {},
  opener: undefined,
};

const HELD = {
  change: CHANGE,
  madeBy: { id: "4012345", signedInAtMs: NOW - 42 * MINUTE_MS },
  askedAtMs: NOW,
};

const ASKING: SignInFlow = { ...HELD, kind: SaveFlowKinds.ASKING };

function renderDialog(flow: SignInFlow | undefined) {
  const onContinue = vi.fn<() => void>();
  const onCancel = vi.fn<() => void>();
  render(
    <SignInDialog flow={flow} onCancel={onCancel} onContinue={onContinue} />,
  );
  return { onContinue, onCancel };
}

describe("SignInDialog", () => {
  it("stays closed while no save waits on a sign-in", () => {
    renderDialog(undefined);

    const dialog = screen.getByRole("dialog", { hidden: true });
    expect(dialog.closest("[data-state]")?.getAttribute("data-state")).toBe(
      "closed",
    );
    expect(dialog.textContent).toBe("");
  });

  it("names the change and how old the sign-in is", () => {
    renderDialog(ASKING);

    const dialog = screen.getByRole("dialog", {
      name: "Sign in again to save",
    });
    expect(dialog.textContent).toContain("Let cara sign in");
    expect(dialog.textContent).toContain(
      "from the last 15 minutes. You signed in 42 minutes ago.",
    );
  });

  it("leaves the age out when the session does not say it", () => {
    renderDialog({ ...ASKING, madeBy: undefined });

    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("from the last 15 minutes.");
    expect(dialog.textContent).not.toContain("You signed in");
  });

  it("lands focus on Cancel", () => {
    renderDialog(ASKING);

    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Cancel" }),
    );
  });

  it("continues and cancels through its two buttons, and Escape", () => {
    const { onContinue, onCancel } = renderDialog(ASKING);

    fireEvent.click(
      screen.getByRole("button", { name: "Continue with GitHub" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("says why it is back, as an alert", () => {
    renderDialog({ ...ASKING, setback: SignInSetbacks.DIFFERENT_PERSON });

    expect(screen.getByRole("alert").textContent).toBe(
      "You signed in as a different GitHub account. Nothing was saved. Sign in as the account that made this change to save it.",
    );
  });

  it("holds its primary and says it waits while the window is open", () => {
    const { onContinue } = renderDialog({
      ...HELD,
      kind: SaveFlowKinds.WAITING,
      attempt: 1,
    });

    const waiting = screen.getByRole("button", { name: "Waiting for GitHub…" });
    fireEvent.click(waiting);

    expect(waiting.getAttribute("aria-busy")).toBe("true");
    expect(onContinue).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe(
      "Waiting for the sign-in in the other window.",
    );
  });

  it("offers a same-tab sign-in when the window is blocked", () => {
    window.history.replaceState(null, "", "/settings?tab=instance");
    renderDialog({ ...HELD, kind: SaveFlowKinds.BLOCKED });

    expect(screen.getByRole("alert").textContent).toContain(
      "Your browser blocked the sign-in window.",
    );
    expect(
      screen
        .getByRole("link", { name: "Sign in in this tab" })
        .getAttribute("href"),
    ).toBe("/api/auth/github?returnTo=%2Fsettings%3Ftab%3Dinstance");
    expect(
      screen.getByRole("button", { name: "Continue with GitHub" }),
    ).toBeTruthy();
  });
});
