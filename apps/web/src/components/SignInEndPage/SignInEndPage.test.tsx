// @vitest-environment jsdom
import { SignInOutcomes } from "contract";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { listenForSignInOutcome } from "@web/data/sign-in-window";
import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { SignInEndPage } from "./index";

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("SignInEndPage", () => {
  it("says a separate-window sign-in went through", () => {
    render(<SignInEndPage outcome={SignInOutcomes.SIGNED_IN} />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "You're signed in",
    );
    expect(
      screen.getByText("Close this window to go back to MergeBrief."),
    ).toBeTruthy();
  });

  it("names the reason a sign-in failed", () => {
    render(<SignInEndPage outcome={SignInOutcomes.NOT_ALLOWED} />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Sign-in didn't complete",
    );
    expect(
      screen.getByText(
        "This GitHub account isn't allowed on this instance. Close this window and ask whoever runs it for access.",
      ),
    ).toBeTruthy();
  });

  it("says a sign-in cancelled on GitHub changed nothing", () => {
    render(<SignInEndPage outcome={SignInOutcomes.CANCELLED} />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Sign-in cancelled",
    );
  });

  it("stays neutral when the outcome is missing", () => {
    render(<SignInEndPage outcome={undefined} />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "This window has finished",
    );
  });

  it("tells the page that started the sign-in how it ended", () => {
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
    const onOutcome = vi.fn();
    listenForSignInOutcome(onOutcome);

    render(<SignInEndPage outcome={SignInOutcomes.CANCELLED} />);

    expect(onOutcome).toHaveBeenCalledWith(SignInOutcomes.CANCELLED);
  });

  it("offers no way into the app", () => {
    render(<SignInEndPage outcome={SignInOutcomes.SIGNED_IN} />);

    expect(screen.queryAllByRole("link")).toEqual([]);
    expect(screen.getByRole("main")).toBeTruthy();
  });
});
