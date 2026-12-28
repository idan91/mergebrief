// @vitest-environment jsdom
import {
  QueryClient,
  QueryClientProvider,
  focusManager,
} from "@tanstack/react-query";
import { I18nextProvider } from "react-i18next";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appI18n } from "../../../../../i18n/I18nProvider";
import { SpendSection } from ".";

const fetchMock = vi.fn<typeof fetch>();
const SPEND_POLL_MS = 60_000;

const DAY = {
  dayStartedAt: "2026-10-19T00:00:00.000Z",
  resetsAt: "2026-10-20T00:00:00.000Z",
};

function answerSpend(body: object): void {
  fetchMock.mockImplementation(() => Promise.resolve(Response.json(body)));
}

function answerFailure(): Promise<Response> {
  return Promise.resolve(
    Response.json({ code: "internal-error" }, { status: 500 }),
  );
}

function mountPanel(active: boolean) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  function makeTree(shown: boolean) {
    return (
      <I18nextProvider i18n={appI18n}>
        <QueryClientProvider client={queryClient}>
          <SpendSection active={shown} />
        </QueryClientProvider>
      </I18nextProvider>
    );
  }
  const view = render(makeTree(active));
  return {
    show: () => {
      view.rerender(makeTree(true));
    },
    hide: () => {
      view.rerender(makeTree(false));
    },
  };
}

function stubFrameNow(): void {
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) => {
    frame(0);
    return 0;
  });
}

function answerRefusal(): void {
  const refusal = { error: "operator only", code: "operator-only" };
  fetchMock.mockImplementation(() =>
    Promise.resolve(Response.json(refusal, { status: 403 })),
  );
}

function renderPanel(): void {
  mountPanel(true);
}

async function findCountLine(): Promise<string> {
  const heading = await screen.findByRole("heading", { name: "Daily runs" });
  // The count box leads with the count line; the meter, the reset line, the
  // stale line and the capped note follow it.
  const countBox = heading.nextElementSibling;
  return countBox?.firstElementChild?.textContent ?? "";
}

function readResetLine(): string {
  return screen.getByText(/The count resets at/).textContent ?? "";
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  cleanup();
  fetchMock.mockReset();
});

describe("SpendSection", () => {
  it("says today's runs against the cap, what is left and when it resets", async () => {
    answerSpend({ startedRuns: 37, cap: 50, ...DAY });
    renderPanel();

    const countLine = await findCountLine();

    expect(countLine).toBe("37 of 50 runs 13 remaining");
    expect(readResetLine()).toMatch(/^The count resets at .+ UTC, .+\.$/);
    expect(
      screen.getByText(
        "Starting a high-level explanation counts as one run toward the same daily cap as briefs, or two when the first answer leaves out what the title names. A very large pull request is explained in parts: one run for each part, plus one, and one more for each call made again. Reusing an answer uses none.",
      ),
    ).toBeDefined();
    expect(
      screen.getByRole("img", { name: "37 of 50 runs started today" }),
    ).toBeTruthy();
  });

  it("names the large runs that took several of today's runs under the meter", async () => {
    answerSpend({
      startedRuns: 37,
      cap: 50,
      largeRuns: { runs: 2, units: 12 },
      ...DAY,
    });
    renderPanel();

    const countLine = await findCountLine();

    expect(countLine).toBe("37 of 50 runs 13 remaining");
    expect(readResetLine()).toMatch(
      /^2 runs briefed in parts took 12 of them\. The count resets at/,
    );
  });

  it("names one large run on an uncapped Instance", async () => {
    answerSpend({ startedRuns: 9, largeRuns: { runs: 1, units: 8 }, ...DAY });
    renderPanel();

    const countLine = await findCountLine();

    expect(countLine).toBe("9 runs No daily cap");
    expect(readResetLine()).toMatch(
      /^1 run briefed in parts took 8 of them\. The count resets at/,
    );
  });

  it("says one run in the singular against a cap of one", async () => {
    answerSpend({ startedRuns: 0, cap: 1, ...DAY });
    renderPanel();

    const countLine = await findCountLine();

    expect(countLine).toBe("0 of 1 run 1 remaining");
  });

  it("shows none remaining and warns pushes are skipped at the cap", async () => {
    answerSpend({ startedRuns: 50, cap: 50, ...DAY });
    renderPanel();

    const countLine = await findCountLine();

    expect(countLine).toBe("50 of 50 runs 0 remaining");
    expect(
      screen.getByRole("img", { name: "50 of 50 runs started today" }),
    ).toBeTruthy();
    expect(screen.getByText(/New pushes are skipped/)).toBeTruthy();
  });

  it("names the push or paste that briefs a skipped PR, never a Regenerate", async () => {
    answerSpend({ startedRuns: 50, cap: 50, ...DAY });
    renderPanel();

    await findCountLine();
    const note = screen.getByText(/New pushes are skipped/).textContent ?? "";

    expect(note).toContain("is briefed as usual on its next push");
    expect(note).toContain("when its URL is pasted again");
    expect(note).not.toMatch(/regenerate/i);
  });

  it("keeps the warning away while runs are left", async () => {
    answerSpend({ startedRuns: 46, cap: 50, ...DAY });
    renderPanel();

    await findCountLine();

    expect(screen.queryByText(/New pushes are skipped/)).toBeNull();
  });

  it("counts an uncapped Instance's runs and draws no meter", async () => {
    answerSpend({ startedRuns: 1, ...DAY });
    renderPanel();

    const countLine = await findCountLine();

    expect(countLine).toBe("1 run No daily cap");
    expect(readResetLine()).toMatch(/^The count resets at/);
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("holds the panel's shape while the read is in flight", () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    renderPanel();

    expect(
      screen.getByRole("status", { name: "Loading today's runs" }),
    ).toBeTruthy();
  });

  it("hands focus to the heading once a retry brings the count", async () => {
    stubFrameNow();
    fetchMock.mockImplementationOnce(() => answerFailure());
    renderPanel();

    await screen.findByRole("heading", {
      name: "Today's runs could not be read",
    });
    answerSpend({ startedRuns: 3, cap: 50, ...DAY });
    const button = screen.getByRole("button", { name: "Try again" });
    button.focus();
    fireEvent.click(button);

    const heading = await screen.findByRole("heading", { name: "Daily runs" });
    await waitFor(() => {
      expect(document.activeElement).toBe(heading);
    });
  });

  it("keeps the retry and says so again when it fails again", async () => {
    fetchMock.mockImplementation(() => answerFailure());
    renderPanel();

    await screen.findByRole("heading", {
      name: "Today's runs could not be read",
    });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain(
        "The server did not answer",
      );
    });
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("keeps focus on the retry while a background poll is in flight", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchMock.mockImplementationOnce(() => answerFailure());
    renderPanel();
    await screen.findByRole("heading", {
      name: "Today's runs could not be read",
    });
    const button = screen.getByRole("button", { name: "Try again" });
    button.focus();
    fetchMock.mockImplementation(() => new Promise(() => {}));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SPEND_POLL_MS);
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(button);
  });

  it("hands focus to the heading when a poll replaces a focused retry", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchMock.mockImplementationOnce(() => answerFailure());
    renderPanel();
    await screen.findByRole("heading", {
      name: "Today's runs could not be read",
    });
    screen.getByRole("button", { name: "Try again" }).focus();
    answerSpend({ startedRuns: 3, cap: 50, ...DAY });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SPEND_POLL_MS);
    });

    const heading = screen.getByRole("heading", { name: "Daily runs" });
    expect(document.activeElement).toBe(heading);
  });

  it("leaves focus alone when a poll replaces an unfocused failure", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchMock.mockImplementationOnce(() => answerFailure());
    renderPanel();
    await screen.findByRole("heading", {
      name: "Today's runs could not be read",
    });
    answerSpend({ startedRuns: 3, cap: 50, ...DAY });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SPEND_POLL_MS);
    });

    expect(screen.getByRole("heading", { name: "Daily runs" })).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });

  it("keeps the last count on screen when a background poll fails", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answerSpend({ startedRuns: 3, cap: 50, ...DAY });
    renderPanel();
    await findCountLine();
    fetchMock.mockImplementation(() => answerFailure());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SPEND_POLL_MS);
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", { name: "Daily runs" })).toBeTruthy();
    expect(
      screen.getByText(/The latest refresh failed. This count was read at/),
    ).toBeTruthy();
    expect(
      screen.queryByRole("heading", { name: "Today's runs could not be read" }),
    ).toBeNull();
  });

  it("reads nothing while its tab is hidden and reads once it shows", async () => {
    answerSpend({ startedRuns: 3, cap: 50, ...DAY });
    const panel = mountPanel(false);

    expect(fetchMock).not.toHaveBeenCalled();
    panel.show();

    await findCountLine();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("settles an operator-only refusal with no retry and no polling", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answerRefusal();
    renderPanel();

    await screen.findByRole("heading", {
      name: "Today's runs are for operators",
    });
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await vi.advanceTimersByTimeAsync(SPEND_POLL_MS);
    });

    expect(
      screen.getByText(/Only an operator of this instance can read/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("replaces a held count with the refusal once a poll is refused", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answerSpend({ startedRuns: 3, cap: 50, ...DAY });
    renderPanel();
    await findCountLine();
    answerRefusal();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SPEND_POLL_MS);
    });

    expect(
      screen.getByRole("heading", { name: "Today's runs are for operators" }),
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Daily runs" })).toBeNull();
  });

  it("hands focus to the refusal heading when a retry is refused", async () => {
    stubFrameNow();
    fetchMock.mockImplementationOnce(() => answerFailure());
    renderPanel();
    await screen.findByRole("heading", {
      name: "Today's runs could not be read",
    });
    answerRefusal();
    const button = screen.getByRole("button", { name: "Try again" });
    button.focus();

    fireEvent.click(button);

    const heading = await screen.findByRole("heading", {
      name: "Today's runs are for operators",
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(heading);
    });
  });

  it("asks nothing again when a refused panel's tab shows again", async () => {
    answerRefusal();
    const panel = mountPanel(true);
    await screen.findByRole("heading", {
      name: "Today's runs are for operators",
    });

    panel.hide();
    panel.show();

    expect(
      screen.getByRole("heading", { name: "Today's runs are for operators" }),
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("states how far the count is past a lowered cap", async () => {
    answerSpend({ startedRuns: 53, cap: 50, ...DAY });
    renderPanel();

    const countLine = await findCountLine();

    expect(countLine).toBe("53 of 50 runs 3 over the cap");
    expect(
      screen.getByRole("img", { name: "53 of 50 runs started today" }),
    ).toBeTruthy();
    expect(screen.getByText(/New pushes are skipped/)).toBeTruthy();
  });
});
