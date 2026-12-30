// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ApiErrorCodes } from "../../../../data/apiFetch";
import { FailedInbox } from ".";

describe("FailedInbox", () => {
  it("names GitHub for its wire code and the server for any other", () => {
    render(
      <FailedInbox
        code={ApiErrorCodes.GITHUB_UNAVAILABLE}
        onRetry={vi.fn(async () => false)}
      />,
    );
    expect(screen.getByText(/GitHub did not answer/)).toBeTruthy();
    cleanup();

    render(
      <FailedInbox
        code={ApiErrorCodes.INTERNAL_ERROR}
        onRetry={vi.fn(async () => false)}
      />,
    );
    expect(screen.getByText(/The server did not answer/)).toBeTruthy();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Briefs could not be loaded",
      }),
    ).toBeTruthy();
  });

  it("a retry that fails again is announced and keeps the button", async () => {
    render(
      <FailedInbox
        code={ApiErrorCodes.INTERNAL_ERROR}
        onRetry={vi.fn(async () => false)}
      />,
    );
    const button = screen.getByRole("button", { name: "Try again" });

    await act(async () => {
      fireEvent.click(button);
    });

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe(
        "The server did not answer. Try again in a moment.",
      );
    });
    expect(button.getAttribute("aria-busy")).not.toBe("true");
  });

  it("a retry that throws frees the button and is announced", async () => {
    render(
      <FailedInbox
        code={ApiErrorCodes.INTERNAL_ERROR}
        onRetry={vi.fn(async () => {
          throw new Error("aborted");
        })}
      />,
    );
    const button = screen.getByRole("button", { name: "Try again" });

    await act(async () => {
      fireEvent.click(button);
    });

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe(
        "The server did not answer. Try again in a moment.",
      );
    });
    expect(button.getAttribute("aria-busy")).not.toBe("true");
  });

  it("hands its focus to main when the list takes its place", async () => {
    const onRetry = vi.fn(async () => true);
    const { rerender } = render(
      <main id="main-content" tabIndex={-1}>
        <FailedInbox code={ApiErrorCodes.INTERNAL_ERROR} onRetry={onRetry} />
      </main>,
    );
    screen.getByRole("button", { name: "Try again" }).focus();

    rerender(<main id="main-content" tabIndex={-1} />);

    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole("main"));
    });
  });

  it("leaves focus in a field outside it when a retry brings the list", async () => {
    const onRetry = vi.fn(async () => true);
    render(
      <main id="main-content" tabIndex={-1}>
        <FailedInbox code={ApiErrorCodes.INTERNAL_ERROR} onRetry={onRetry} />
        <input aria-label="Other" />
      </main>,
    );
    const field = screen.getByRole("textbox", { name: "Other" });
    field.focus();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    await act(
      () => new Promise((resolve) => window.requestAnimationFrame(resolve)),
    );

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(field);
    expect(screen.getByRole("status").textContent).toBe("");
  });
});
