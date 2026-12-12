// @vitest-environment jsdom
import { fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  shouldPromptOnLeave,
  useUnsavedComposerText,
} from "@web/hooks/useUnsavedComposerGuard";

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
  needsPassphrase: false,
  run: () => Promise.resolve(),
  onFailed: () => {},
  opener: undefined,
  guardIds: ["held-change"],
};

const HELD = {
  change: CHANGE,
  madeBy: { id: "4012345", signedInAtMs: NOW - 42 * MINUTE_MS },
  askedAtMs: NOW,
};

const ASKING: SignInFlow = { ...HELD, kind: SaveFlowKinds.ASKING };

const NEEDING = { ...HELD, change: { ...CHANGE, needsPassphrase: true } };
const ASKING_WITH_FIELD: SignInFlow = {
  ...NEEDING,
  kind: SaveFlowKinds.ASKING,
};

function renderDialog(flow: SignInFlow | undefined) {
  const onContinue = vi.fn<(passphrase: string | undefined) => void>();
  const onCancel = vi.fn<() => void>();
  const view = render(
    <SignInDialog flow={flow} onCancel={onCancel} onContinue={onContinue} />,
  );
  function showFlow(next: SignInFlow | undefined): void {
    view.rerender(
      <SignInDialog flow={next} onCancel={onCancel} onContinue={onContinue} />,
    );
  }
  return { onContinue, onCancel, showFlow };
}

function readField(): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>("Host passphrase");
}

function readFieldProblem(): string | null | undefined {
  const problemId = readField().getAttribute("aria-describedby")?.split(" ")[1];
  return problemId === undefined
    ? undefined
    : document.getElementById(problemId)?.textContent;
}

afterEach(() => {
  vi.useRealTimers();
});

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

  it("leaves the age out when the clock calls the sign-in fresh", () => {
    renderDialog({
      ...ASKING,
      madeBy: { id: "4012345", signedInAtMs: NOW + 3 * MINUTE_MS },
    });

    const dialog = screen.getByRole("dialog", {
      name: "Sign in again to save",
    });
    expect(dialog.textContent).toContain(
      "Saving a setting needs a GitHub sign-in from the last 15 minutes.",
    );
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

    expect(onContinue).toHaveBeenCalledExactlyOnceWith(undefined);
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

  it("lets the same-tab sign-in leave the page without the leave prompt", () => {
    renderHook(() => {
      useUnsavedComposerText("held-change", true);
    });
    renderDialog({ ...HELD, kind: SaveFlowKinds.BLOCKED });
    expect(shouldPromptOnLeave()).toBe(true);

    fireEvent.click(screen.getByRole("link", { name: "Sign in in this tab" }));

    expect(shouldPromptOnLeave()).toBe(false);
  });

  it("keeps the leave prompt for other unsaved text on the page", () => {
    renderHook(() => {
      useUnsavedComposerText("held-change", true);
      useUnsavedComposerText("other-row", true);
    });
    renderDialog({ ...HELD, kind: SaveFlowKinds.BLOCKED });

    fireEvent.click(screen.getByRole("link", { name: "Sign in in this tab" }));

    expect(shouldPromptOnLeave()).toBe(true);
  });

  it("keeps the lift past the click's task until the leave reads it", () => {
    vi.useFakeTimers();
    renderHook(() => {
      useUnsavedComposerText("held-change", true);
    });
    renderDialog({ ...HELD, kind: SaveFlowKinds.BLOCKED });

    fireEvent.click(screen.getByRole("link", { name: "Sign in in this tab" }));
    vi.runOnlyPendingTimers();

    expect(shouldPromptOnLeave()).toBe(false);
  });

  it("asks again on the leave after the one the click lifted", () => {
    renderHook(() => {
      useUnsavedComposerText("held-change", true);
    });
    renderDialog({ ...HELD, kind: SaveFlowKinds.BLOCKED });

    fireEvent.click(screen.getByRole("link", { name: "Sign in in this tab" }));
    expect(shouldPromptOnLeave()).toBe(false);

    expect(shouldPromptOnLeave()).toBe(true);
  });

  it("asks again once the held flow ends before the page leaves", () => {
    renderHook(() => {
      useUnsavedComposerText("held-change", true);
    });
    const dialog = renderDialog({ ...HELD, kind: SaveFlowKinds.BLOCKED });
    fireEvent.click(screen.getByRole("link", { name: "Sign in in this tab" }));

    dialog.showFlow(undefined);

    expect(shouldPromptOnLeave()).toBe(true);
  });

  it("keeps the leave prompt for a same-tab link opened elsewhere", () => {
    renderHook(() => {
      useUnsavedComposerText("held-change", true);
    });
    renderDialog({ ...HELD, kind: SaveFlowKinds.BLOCKED });

    fireEvent.click(screen.getByRole("link", { name: "Sign in in this tab" }), {
      metaKey: true,
    });

    expect(shouldPromptOnLeave()).toBe(true);
  });

  it("has no passphrase field for a change that does not need it", () => {
    renderDialog(ASKING);

    expect(screen.queryByLabelText("Host passphrase")).toBeNull();
  });
});

describe("SignInDialog for a change that needs the passphrase", () => {
  it("shows the field above the hint and lands focus on it", () => {
    renderDialog(ASKING_WITH_FIELD);

    const field = readField();
    expect(field.type).toBe("password");
    expect(field.autocomplete).toBe("off");
    expect(field.maxLength).toBe(256);
    expect(document.activeElement).toBe(field);
    const hint = screen.getByText(/GitHub opens in a separate window/);
    const follows = field.compareDocumentPosition(hint);
    expect(follows & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("opens no window for an empty field and says why", () => {
    const { onContinue } = renderDialog(ASKING_WITH_FIELD);

    fireEvent.click(
      screen.getByRole("button", { name: "Continue with GitHub" }),
    );

    expect(onContinue).not.toHaveBeenCalled();
    expect(readFieldProblem()).toBe("Enter the host passphrase.");
    expect(readField().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(readField());
  });

  it("continues with what was typed, and typing clears the problem", () => {
    const { onContinue } = renderDialog(ASKING_WITH_FIELD);
    const continueButton = screen.getByRole("button", {
      name: "Continue with GitHub",
    });
    fireEvent.click(continueButton);

    fireEvent.change(readField(), { target: { value: "correct horse" } });
    expect(readFieldProblem()).toBe("");
    expect(readField().getAttribute("aria-invalid")).toBeNull();
    fireEvent.click(continueButton);

    expect(onContinue).toHaveBeenCalledExactlyOnceWith("correct horse");
  });

  it("keeps the field in place, read-only, while the window is open", () => {
    const { showFlow } = renderDialog(ASKING_WITH_FIELD);
    fireEvent.change(readField(), { target: { value: "correct horse" } });

    showFlow({ ...NEEDING, kind: SaveFlowKinds.WAITING, attempt: 1 });

    expect(readField().readOnly).toBe(true);
    expect(readField().value).toBe("correct horse");
  });

  it("keeps the field when the browser blocks the window", () => {
    renderDialog({ ...NEEDING, kind: SaveFlowKinds.BLOCKED });

    expect(readField().readOnly).toBe(false);
  });
});
