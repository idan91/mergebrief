// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WaitReasons } from "contract";
import { PrStates } from "types";
import { I18nProvider } from "../../../../../i18n/I18nProvider";

import type { RerunNoteInput } from "../failed-head";
import { WaitCard, type WaitCardProps } from ".";

const OPEN_INSTALLED: RerunNoteInput = {
  prState: PrStates.OPEN,
  appInstalled: true,
};
const STALLED_LINE =
  "Generation for this push stopped: its queued job used every attempt.";
const TRACK_NAME = "Generation progress";
const STARTED_AT = "2026-10-28T09:12:00.000Z";

/** A pending first brief, with no span, unless a test says otherwise. */
function makeWaitCard(overrides: Partial<WaitCardProps> = {}) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <WaitCard
          parts={overrides.parts}
          pendingNotice={overrides.pendingNotice}
          phase={overrides.phase}
          prNumber={7}
          prTitle={overrides.prTitle}
          repoId="42"
          repoSlug={overrides.repoSlug}
          rerun={overrides.rerun ?? OPEN_INSTALLED}
          span={undefined}
          startedAt={overrides.startedAt}
          status={overrides.status ?? "pending"}
          waitReason={overrides.waitReason}
        />
      </I18nProvider>
    </QueryClientProvider>
  );
}

function readStepLines(): (string | null)[] {
  const track = screen.getByRole("list", { name: TRACK_NAME });
  return within(track)
    .getAllByRole("listitem")
    .map((step) => step.querySelector(".sr-only")?.textContent ?? null);
}

const BAR_HEIGHT_PX = 44;

class StubIntersectionObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

/** Lays the bar out as the browser would once the page has scrolled it to the top. */
function stubBarPinnedAtTop(): void {
  const sheet = document.createElement("style");
  sheet.textContent =
    '[data-testid="wait-track-bar"] { position: sticky; top: 0px; }';
  document.head.append(sheet);
  vi.stubGlobal("IntersectionObserver", StubIntersectionObserver);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 0, BAR_HEIGHT_PX),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.head.querySelector("style")?.remove();
});

describe("WaitCard on a stalled head", () => {
  it("names no brief coming and holds the mark still", () => {
    render(makeWaitCard({ waitReason: WaitReasons.STALLED }));

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      STALLED_LINE,
    );
    expect(
      screen.getByText(/^No brief is on the way for this push\. A new push/),
    ).toBeTruthy();
    expect(screen.queryByTestId("wait-loader")).toBeNull();
    expect(screen.getByTestId("wait-still-mark")).toBeTruthy();
  });

  it("shows no track and no progress line, which would promise progress", () => {
    render(makeWaitCard({ waitReason: WaitReasons.STALLED }));

    expect(screen.queryByRole("list", { name: TRACK_NAME })).toBeNull();
    expect(screen.queryByTestId("wait-progress")).toBeNull();
  });

  it("tells the page no track bar is drawn to pin under", () => {
    const view = render(makeWaitCard({ waitReason: WaitReasons.STALLED }));

    expect(screen.getByRole("main").dataset["state"]).toBe("stalled");

    view.rerender(makeWaitCard());

    expect(screen.getByRole("main").dataset["state"]).toBe("tracking");
  });

  it("points a stalled url row at a paste", () => {
    const urlRow = { ...OPEN_INSTALLED, appInstalled: false };
    render(makeWaitCard({ rerun: urlRow, waitReason: WaitReasons.STALLED }));

    expect(
      screen.getByText(/Paste this pull request's URL on the home page/),
    ).toBeTruthy();
  });
});

describe("WaitCard on a pending wait", () => {
  it("shows the loader and a track with no step started", () => {
    render(makeWaitCard());

    expect(screen.getByTestId("wait-loader")).toBeTruthy();
    expect(readStepLines()).toEqual([
      "Fetch, not started",
      "Redact, not started",
      "Generate, not started",
      "Save, not started",
    ]);
  });

  it("puts the draft notice in the heading in place of the generic line", () => {
    const notice = "Drafts wait ten minutes for more commits.";
    render(makeWaitCard({ pendingNotice: notice }));

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(notice);
  });

  it("keeps the wait reason in the heading while it waits for a slot", () => {
    render(makeWaitCard({ waitReason: WaitReasons.WAITING_FOR_SLOT }));

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Other briefs are generating. This one starts when a slot frees up.",
    );
    expect(screen.getByRole("list", { name: TRACK_NAME })).toBeTruthy();
  });

  it("holds an empty progress region ready and names no parts", () => {
    render(makeWaitCard({ parts: { done: 0, total: 57 } }));

    const note = screen.getByTestId("wait-progress");
    expect(note.getAttribute("aria-live")).toBe("polite");
    expect(note.textContent.trim()).toBe("");
    expect(screen.queryByText(/parts/)).toBeNull();
  });
});

describe("WaitCard on a running run", () => {
  it("marks the phase reached on the track under the phase heading", () => {
    render(makeWaitCard({ status: "running", phase: "redacting" }));

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Redacting secrets…",
    );
    expect(readStepLines()).toEqual([
      "Fetch, done",
      "Redact, in progress",
      "Generate, not started",
      "Save, not started",
    ]);
  });

  it("claims no step for a phase outside the vocabulary", () => {
    render(makeWaitCard({ status: "running", phase: "constructor" }));

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Generating the brief…",
    );
    expect(readStepLines()[0]).toBe("Fetch, not started");
  });

  it("reads the parts done and the start time in one polite region", () => {
    render(
      makeWaitCard({
        parts: { done: 23, total: 57 },
        phase: "generating",
        startedAt: STARTED_AT,
        status: "running",
      }),
    );

    const note = screen.getByTestId("wait-progress");
    expect(note.textContent).toMatch(
      /^Part 23 of 57 done\. Started \d{1,2}:\d{2}/,
    );
    expect(note.getAttribute("aria-live")).toBe("polite");
    expect(note.getAttribute("aria-atomic")).toBe("true");
  });

  it("names the parts planned before any landed", () => {
    render(
      makeWaitCard({
        parts: { done: 0, total: 57 },
        phase: "generating",
        status: "running",
      }),
    );

    expect(screen.getByTestId("wait-progress").textContent.trim()).toBe(
      "Generating in 57 parts.",
    );
  });

  it("marks the bar pinned on a page that loads scrolled past it", () => {
    stubBarPinnedAtTop();
    render(makeWaitCard({ status: "running", phase: "generating" }));

    expect(
      screen.getByTestId("wait-track-bar").hasAttribute("data-stuck"),
    ).toBe(true);
  });

  it("marks the bar pinned when a stalled wait starts running", () => {
    stubBarPinnedAtTop();
    const view = render(makeWaitCard({ waitReason: WaitReasons.STALLED }));

    view.rerender(makeWaitCard({ status: "running", phase: "generating" }));

    expect(
      screen.getByTestId("wait-track-bar").hasAttribute("data-stuck"),
    ).toBe(true);
  });
});

/** The page's status head, apart from the small copy the pinned bar keeps. */
function readStatusHead() {
  const head = screen.getByRole("heading").closest("header");
  if (head === null) {
    throw new Error("the status heading sits outside a header");
  }
  return within(head);
}

describe("WaitCard naming the pull request", () => {
  it("shows the title and the repository with the number", () => {
    render(makeWaitCard({ prTitle: "Fix the parser", repoSlug: "octo/hello" }));

    const head = readStatusHead();
    expect(head.getByText("Fix the parser")).toBeTruthy();
    expect(head.getByText("octo/hello #7")).toBeTruthy();
  });

  it("shows only the part its meta carries", () => {
    render(makeWaitCard({ prTitle: "Fix the parser" }));

    expect(readStatusHead().getByText("Fix the parser")).toBeTruthy();
    expect(screen.queryByText(/#7/)).toBeNull();
  });

  it("keeps the status as the page's one heading", () => {
    render(makeWaitCard({ prTitle: "Fix the parser", repoSlug: "octo/hello" }));

    expect(screen.getAllByRole("heading")).toHaveLength(1);
  });
});

describe("WaitCard as the page's main region", () => {
  it("is the skip link's target and takes programmatic focus", () => {
    render(makeWaitCard());

    const main = screen.getByRole("main");
    expect(main.id).toBe("main-content");
    expect(main.getAttribute("tabindex")).toBe("-1");
  });

  it("says where the diff will appear while the span is unknown", () => {
    render(makeWaitCard());

    expect(screen.getByText(/once the span is known/)).toBeTruthy();
  });
});

describe("WaitCard hydrated in another time zone than the server's", () => {
  const serverZone = process.env["TZ"];

  afterEach(() => {
    process.env["TZ"] = serverZone;
  });

  it("renders the start time in the viewer's zone with no hydration error", async () => {
    const card = makeWaitCard({
      phase: "generating",
      startedAt: STARTED_AT,
      status: "running",
    });
    process.env["TZ"] = "UTC";
    const container = document.createElement("div");
    container.innerHTML = renderToString(card);
    document.body.append(container);
    process.env["TZ"] = "Asia/Kolkata";
    const recoverableErrors: unknown[] = [];

    await act(async () => {
      hydrateRoot(container, card, {
        onRecoverableError: (error) => recoverableErrors.push(error),
      });
    });

    expect(recoverableErrors).toEqual([]);
    expect(container.textContent).toContain("Started 2:42");
    container.remove();
  });
});
