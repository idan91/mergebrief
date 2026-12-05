// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { writeSingleKeyShortcutsOn } from "@web/utils/single-key-shortcuts";
import { makeDiff } from "./changed-files/test-utils";
import {
  answerDiffTimeout,
  answerDiffUnavailable,
} from "./files-reading/test-utils";
import {
  WAIT_SPAN,
  landDiff,
  makeWaitClient,
  makeWaitPageOn,
} from "./test-utils";

const PUSHED_SPAN = { base: "base1234", head: "head5678" };
const SECOND_PUSH_SPAN = { base: "base1234", head: "head9abc" };
/** The tree lists a folder's files before a lone file folded into its folder: app.ts, util.ts, docs/apps.md. */
const DIFF = makeDiff(["docs/apps.md", "src/util.ts", "src/app.ts"]);
const RAIL_NAME = "Changed files";
const FILTER_NAME = "Filter files";

const scrollIntoView = vi.fn();
/** Frames the page asked for and has neither been given nor taken back, by id. */
const pendingFrames = new Map<number, FrameRequestCallback>();
let lastFrameId = 0;

function requestFrame(frame: FrameRequestCallback): number {
  lastFrameId += 1;
  pendingFrames.set(lastFrameId, frame);
  return lastFrameId;
}

function cancelFrame(id: number): void {
  pendingFrames.delete(id);
}

/** Runs every frame asked for, and the frames those ask for, until none is left. */
function runFrames(): void {
  while (pendingFrames.size > 0) {
    const frames = [...pendingFrames.values()];
    pendingFrames.clear();
    for (const frame of frames) {
      frame(0);
    }
  }
}

function countLandingsOn(file: HTMLElement): number {
  return scrollIntoView.mock.contexts.filter((landed) => landed === file)
    .length;
}

interface WaitView {
  /** Moves the page to another span, whose diff is not read yet. */
  showSpan: (span: typeof WAIT_SPAN) => void;
  /** Lands a span's diff, as its read would. */
  landDiff: (span: typeof WAIT_SPAN, diff: string) => void;
}

/** `null` leaves the diff unread, so the page waits on it. */
function renderWait(diff: string | null = DIFF): WaitView {
  const client = makeWaitClient();
  if (diff !== null) {
    landDiff(client, WAIT_SPAN, diff);
  }
  const view = render(makeWaitPageOn(client, WAIT_SPAN));

  return {
    showSpan: (span) => {
      view.rerender(makeWaitPageOn(client, span));
    },
    landDiff: (span, landed) => {
      landDiff(client, span, landed);
    },
  };
}

/** Holds the diff's read in flight; the returned function answers it. */
function holdDiffRead(): (answer: Response) => void {
  let answerRead: (answer: Response) => void = () => {};
  const read = new Promise<Response>((resolve) => {
    answerRead = resolve;
  });
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockReturnValue(read));
  return (answer) => {
    answerRead(answer);
  };
}

function getRail(): HTMLElement {
  return screen.getByRole("navigation", { name: RAIL_NAME });
}

/** The part of the rail the diff brings: its facts, its tree and its key hints. */
function getRailFiles(): HTMLElement {
  return within(getRail()).getByTestId("file-rail-files");
}

function getRailFilter(): HTMLInputElement {
  return within(getRail()).getByRole("searchbox", { name: FILTER_NAME });
}

/** The filter the list carries where no rail is drawn. */
function getListFilter(): HTMLInputElement | undefined {
  const railFilter = getRailFilter();
  return screen
    .getAllByRole<HTMLInputElement>("searchbox", { name: FILTER_NAME })
    .find((filter) => filter !== railFilter);
}

function typeFilter(text: string): void {
  fireEvent.change(getRailFilter(), { target: { value: text } });
}

function pressPageKey(key: string, modifiers: KeyboardEventInit = {}): void {
  fireEvent.keyDown(document.body, { key, ...modifiers });
}

function readListedFiles(): string[] {
  return screen
    .queryAllByTestId("diff-file")
    .map((file) => file.querySelector("button")?.textContent ?? "")
    .map((label) => label.replace(/\+1$/, ""));
}

function readTreeFiles(): string[] {
  return within(screen.getByTestId("file-tree"))
    .getAllByRole("button")
    .filter((row) => row.dataset["variant"] === "file")
    .map((row) => row.textContent.replace(/\+1$/, ""));
}

function getCurrentTreeRow(): HTMLElement {
  return within(getRail()).getByRole("button", { current: true });
}

function getToggleAll(): HTMLElement {
  return screen.getByRole("button", { name: /^(Expand|Collapse) all$/ });
}

function getListedFile(name: RegExp): HTMLElement {
  const row = within(screen.getByTestId("diff-files")).getByRole("button", {
    name,
  });
  const file = row.closest("li");
  if (file === null) {
    throw new Error("a file row sits in a list item");
  }
  return file;
}

/** jsdom has no AnimationEvent, so React binds `onAnimationEnd` to the webkit name. */
function endAnimationOn(element: Element): void {
  fireEvent(element, new Event("webkitAnimationEnd", { bubbles: true }));
}

function stubTop(element: HTMLElement, top: number): void {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, top, 0, 0),
  );
}

beforeEach(() => {
  scrollIntoView.mockReset();
  pendingFrames.clear();
  Element.prototype.scrollIntoView = scrollIntoView;
  vi.stubGlobal("requestAnimationFrame", requestFrame);
  vi.stubGlobal("cancelAnimationFrame", cancelFrame);
});

afterEach(() => {
  cleanup();
  writeSingleKeyShortcutsOn(true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

describe("WaitCard file rail", () => {
  it("draws the files as a labelled nav beside the page", () => {
    renderWait();

    expect(readTreeFiles()).toEqual(["app.ts", "util.ts", "docs/apps.md"]);
    expect(getRail().compareDocumentPosition(screen.getByRole("main"))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("marks the first file as the one being read", () => {
    renderWait();

    expect(getCurrentTreeRow().textContent).toContain("app.ts");
    expect(
      within(getRail()).getAllByRole("button", { current: true }),
    ).toHaveLength(1);
  });

  it("names the keys that move between files", () => {
    renderWait();

    const hints = screen.getByTestId("file-key-hints");
    expect(hints.textContent).toContain("JKNext, previous file");
  });

  it("drops the key hints while single-key shortcuts are off", () => {
    writeSingleKeyShortcutsOn(false);
    renderWait();

    expect(screen.queryByTestId("file-key-hints")).toBeNull();
  });

  it("keeps the rail's column while the diff loads", () => {
    renderWait(null);

    expect(screen.getByRole("main").parentElement?.dataset["variant"]).toBe(
      "rail",
    );
  });

  it("gives the column back when the diff holds no file", () => {
    renderWait("");

    expect(screen.queryByRole("navigation", { name: RAIL_NAME })).toBeNull();
    expect(screen.getByRole("main").parentElement?.dataset["variant"]).toBe(
      "page",
    );
  });
});

describe("WaitCard while its diff loads", () => {
  beforeEach(() => {
    // The read stays in flight; a test lands its diff.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {})),
    );
  });

  it("hides the loading shapes from assistive tech and says so in text", () => {
    renderWait(null);

    const [label, shapes, shine] =
      screen.getByTestId("diff-list-skeleton").children;

    expect(screen.getByTestId("file-rail-skeleton").ariaHidden).toBe("true");
    expect(label).toBe(screen.getByText("Loading the diff…"));
    expect(label?.className).toBe("sr-only");
    expect(shapes?.ariaHidden).toBe("true");
    expect(shine?.ariaHidden).toBe("true");
    expect(screen.getByTestId("diff-list-skeleton").children).toHaveLength(3);
  });

  it("sweeps the Brief's shine across the rail's shapes and the list's", () => {
    renderWait(null);

    const shines = screen.getAllByTestId("skeleton-shine");

    expect(shines.map((shine) => shine.parentElement)).toEqual([
      screen.getByTestId("file-rail-skeleton"),
      screen.getByTestId("diff-facts-skeleton"),
      screen.getByTestId("diff-list-skeleton"),
    ]);
  });

  it("draws shapes only for what the diff brings, never for a control", () => {
    renderWait(null);

    const shapes = [
      screen.getByTestId("file-rail-skeleton"),
      screen.getByTestId("diff-facts-skeleton"),
      screen.getByTestId("diff-list-skeleton"),
    ];

    expect(screen.getAllByRole("button").length).toBeGreaterThan(0);
    for (const control of [
      ...screen.getAllByRole("button"),
      ...screen.getAllByRole("searchbox"),
      screen.getByTestId("file-key-hints"),
    ]) {
      expect(shapes.some((shape) => shape.contains(control))).toBe(false);
    }
  });

  it("shows the fold-all button at once, unavailable until the files land", async () => {
    const view = renderWait(null);
    const loading = screen.getByRole("button", { name: "Collapse all" });

    expect(loading.getAttribute("aria-disabled")).toBe("true");
    expect(loading.hasAttribute("inert")).toBe(false);

    view.landDiff(WAIT_SPAN, DIFF);
    await screen.findByTestId("diff-files");
    const landed = screen.getByRole("button", { name: "Collapse all" });

    expect(landed.hasAttribute("aria-disabled")).toBe(false);
  });

  it("keeps a reader waiting on the fold-all button on it as it lands", async () => {
    const view = renderWait(null);
    const loading = screen.getByRole("button", { name: "Collapse all" });
    loading.focus();

    view.landDiff(WAIT_SPAN, DIFF);
    await screen.findByTestId("diff-files");
    const landed = screen.getByRole("button", { name: "Collapse all" });

    await waitFor(() => {
      expect(document.activeElement).toBe(landed);
    });
    expect(landed).not.toBe(loading);
  });

  it("draws the key hints as off until the files land", async () => {
    const view = renderWait(null);
    const hints = screen.getByTestId("file-key-hints");
    const readCapStates = () =>
      [...hints.querySelectorAll("kbd")].map((cap) =>
        cap.getAttribute("data-state"),
      );

    expect(hints.getAttribute("data-state")).toBe("off");
    expect(readCapStates()).toEqual(["off", "off", "off"]);

    view.landDiff(WAIT_SPAN, DIFF);
    await screen.findByTestId("diff-files");

    expect(hints.hasAttribute("data-state")).toBe(false);
    expect(readCapStates()).toEqual([null, null, null]);
  });

  it("names the keys between files from the start", () => {
    renderWait(null);

    const hints = screen.getByTestId("file-key-hints");

    expect(hints.textContent).toContain("JKNext, previous file");
  });

  it("keeps the key hints out of the files' arrival", async () => {
    const view = renderWait(null);
    const loading = screen.getByTestId("file-key-hints");

    view.landDiff(WAIT_SPAN, DIFF);
    await screen.findByTestId("diff-files");

    expect(screen.getByTestId("file-key-hints")).toBe(loading);
    expect(screen.getByTestId("file-rail-files").contains(loading)).toBe(false);
  });

  it("draws both layouts' filters unavailable while the diff loads", () => {
    renderWait(null);

    const states = screen
      .getAllByRole("searchbox", { name: FILTER_NAME })
      .map((filter) => filter.getAttribute("aria-disabled"));

    expect(states).toEqual(["true", "true"]);
  });

  it("names no slash key on a filter with nothing to filter yet", () => {
    renderWait(null);

    expect(getRailFilter().hasAttribute("aria-keyshortcuts")).toBe(false);
    expect(within(getRail()).queryByText("/")).toBeNull();
  });

  it("keeps the rail's own filter field, now usable, once the files land", async () => {
    const view = renderWait(null);
    const loading = getRailFilter();

    view.landDiff(WAIT_SPAN, DIFF);
    await screen.findByTestId("diff-files");

    expect(getRailFilter()).toBe(loading);
    expect(loading.hasAttribute("aria-disabled")).toBe(false);
    expect(loading.readOnly).toBe(false);
  });

  it("hands focus from the list's loading filter to the one that lands", async () => {
    const view = renderWait(null);
    const loading = getListFilter();
    loading?.focus();

    view.landDiff(WAIT_SPAN, DIFF);
    await screen.findByTestId("diff-files");

    await waitFor(() => {
      expect(document.activeElement).toBe(getListFilter());
    });
    expect(getListFilter()).not.toBe(loading);
    expect(getListFilter()?.readOnly).toBe(false);
  });

  it("leaves focus on the page when no loading filter held it", async () => {
    const view = renderWait(null);

    view.landDiff(WAIT_SPAN, DIFF);
    await screen.findByTestId("diff-files");
    await Promise.resolve();

    expect(document.activeElement).toBe(document.body);
  });

  it("hands the rail's loading filter's focus to the retry on a timeout", async () => {
    const answerRead = holdDiffRead();
    renderWait(null);
    getRailFilter().focus();

    answerRead(answerDiffTimeout());

    const retry = await screen.findByRole("button", { name: "Try again" });
    await waitFor(() => {
      expect(document.activeElement).toBe(retry);
    });
  });

  it("hands the list's loading filter's focus to the note on a dead read", async () => {
    const answerRead = holdDiffRead();
    renderWait(null);
    getListFilter()?.focus();

    answerRead(answerDiffUnavailable());

    const note = await screen.findByText("The diff is not viewable right now.");
    await waitFor(() => {
      expect(document.activeElement).toBe(note);
    });
  });

  it("eases in files whose page first named no span", async () => {
    const client = makeWaitClient();
    const view = render(makeWaitPageOn(client, undefined));
    view.rerender(makeWaitPageOn(client, WAIT_SPAN));

    landDiff(client, WAIT_SPAN, DIFF);

    await waitFor(() => {
      expect(screen.getByTestId("diff-files").dataset["state"]).toBe("arrived");
    });
  });

  it("eases the rail and the list in where they replace the shapes", async () => {
    const view = renderWait(null);

    view.landDiff(WAIT_SPAN, DIFF);

    await waitFor(() => {
      expect(getRailFiles().dataset["state"]).toBe("arrived");
    });
    expect(screen.getByTestId("diff-files").dataset["state"]).toBe("arrived");
    expect(screen.queryByTestId("diff-list-skeleton")).toBeNull();
  });

  it("drops the mark from both once the list has eased in", async () => {
    const view = renderWait(null);
    view.landDiff(WAIT_SPAN, DIFF);
    const files = await screen.findByTestId("diff-files");

    endAnimationOn(files);

    expect(files.dataset["state"]).toBeUndefined();
    expect(getRailFiles().dataset["state"]).toBeUndefined();
  });

  it("keeps the mark while a row inside the list ends its own animation", async () => {
    const view = renderWait(null);
    view.landDiff(WAIT_SPAN, DIFF);
    const files = await screen.findByTestId("diff-files");

    endAnimationOn(getListedFile(/app\.ts/));

    expect(files.dataset["state"]).toBe("arrived");
  });

  it("paints a diff the page mounts with at once", () => {
    renderWait();

    expect(getRailFiles().dataset["state"]).toBeUndefined();
    expect(screen.getByTestId("diff-files").dataset["state"]).toBeUndefined();
  });
});

describe("WaitCard on a push mid-wait", () => {
  it("keeps the files and the reader's focus while the new diff loads", () => {
    const view = renderWait();
    getRailFilter().focus();

    view.showSpan(PUSHED_SPAN);

    expect(document.activeElement).toBe(getRailFilter());
    expect(readTreeFiles()).toEqual(["app.ts", "util.ts", "docs/apps.md"]);
    expect(readListedFiles()).toEqual([
      "src/app.ts",
      "src/util.ts",
      "docs/apps.md",
    ]);
  });

  it("lists the new diff's files once it lands", async () => {
    // The read of the pushed span stays in flight; the test lands its diff.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const view = renderWait();
    view.showSpan(PUSHED_SPAN);

    view.landDiff(PUSHED_SPAN, makeDiff(["src/app.ts", "src/pushed.ts"]));

    await waitFor(() => {
      expect(readTreeFiles()).toEqual(["app.ts", "pushed.ts"]);
    });
  });

  it("loads the pushed diff afresh on a retry, the last diff's files gone", async () => {
    // The pushed span's first read times out; its retry stays in flight.
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(answerDiffTimeout())
      .mockImplementation(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    const view = renderWait();
    view.showSpan(PUSHED_SPAN);
    const retry = await screen.findByRole("button", { name: "Try again" });

    fireEvent.click(retry);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    });
    expect(readListedFiles()).toEqual([]);
    expect(screen.getByText("Loading the diff…")).toBeTruthy();
    expect(screen.queryByText("Diff loaded.")).toBeNull();

    view.landDiff(PUSHED_SPAN, makeDiff(["src/app.ts", "src/pushed.ts"]));

    await waitFor(() => {
      expect(readListedFiles()).toEqual(["app.ts", "pushed.ts"]);
    });
  });

  it("hands the rail filter's focus to the retry when the push times out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(answerDiffTimeout()),
    );
    const view = renderWait();
    getRailFilter().focus();

    view.showSpan(PUSHED_SPAN);

    const retry = await screen.findByRole("button", { name: "Try again" });
    await waitFor(() => {
      expect(document.activeElement).toBe(retry);
    });
  });

  it("hands the list filter's focus to the retry when the push times out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(answerDiffTimeout()),
    );
    const view = renderWait();
    getListFilter()?.focus();

    view.showSpan(PUSHED_SPAN);

    const retry = await screen.findByRole("button", { name: "Try again" });
    await waitFor(() => {
      expect(document.activeElement).toBe(retry);
    });
  });

  it("hands a filter's focus to the note when the push will not load", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(answerDiffUnavailable()),
    );
    const view = renderWait();
    getRailFilter().focus();

    view.showSpan(PUSHED_SPAN);

    const note = await screen.findByText("The diff is not viewable right now.");
    await waitFor(() => {
      expect(document.activeElement).toBe(note);
    });
  });

  it("leaves focus alone when the push fails and no filter held it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(answerDiffTimeout()),
    );
    const view = renderWait();

    view.showSpan(PUSHED_SPAN);

    await screen.findByRole("button", { name: "Try again" });
    expect(document.activeElement).toBe(document.body);
  });

  it("hands a rail file's focus to the retry when the push times out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(answerDiffTimeout()),
    );
    const view = renderWait();
    getCurrentTreeRow().focus();

    view.showSpan(PUSHED_SPAN);

    const retry = await screen.findByRole("button", { name: "Try again" });
    await waitFor(() => {
      expect(document.activeElement).toBe(retry);
    });
  });

  it("hands a file toggle's focus to the retry when the push times out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(answerDiffTimeout()),
    );
    const view = renderWait();
    within(getListedFile(/app\.ts/))
      .getAllByRole("button")[0]
      ?.focus();
    expect(document.activeElement).not.toBe(document.body);

    view.showSpan(PUSHED_SPAN);

    const retry = await screen.findByRole("button", { name: "Try again" });
    await waitFor(() => {
      expect(document.activeElement).toBe(retry);
    });
  });

  it("hands the fold-all switch's focus to the note when no diff comes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(answerDiffUnavailable()),
    );
    const view = renderWait();
    getToggleAll().focus();

    view.showSpan(PUSHED_SPAN);

    const note = await screen.findByText("The diff is not viewable right now.");
    await waitFor(() => {
      expect(document.activeElement).toBe(note);
    });
  });

  it("hands the list's own focus to the retry when the push times out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(answerDiffTimeout()),
    );
    const view = renderWait();
    screen.getByTestId("diff-files").focus();

    view.showSpan(PUSHED_SPAN);

    const retry = await screen.findByRole("button", { name: "Try again" });
    await waitFor(() => {
      expect(document.activeElement).toBe(retry);
    });
  });

  it("waits for a second push's own diff before focus goes to the files", async () => {
    // The first push's read times out; the second push's stays in flight.
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(answerDiffTimeout())
      .mockImplementation(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    const view = renderWait();
    view.showSpan(PUSHED_SPAN);
    const retry = await screen.findByRole("button", { name: "Try again" });
    retry.focus();

    view.showSpan(SECOND_PUSH_SPAN);

    // The first head's files come back while the second push loads.
    await waitFor(() => {
      expect(readListedFiles()).toHaveLength(3);
    });
    act(runFrames);
    expect(document.activeElement).toBe(document.body);
    expect(screen.queryByText("Diff loaded.")).toBeNull();

    view.landDiff(SECOND_PUSH_SPAN, makeDiff(["src/app.ts", "src/pushed.ts"]));

    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByTestId("diff-files"));
    });
    act(runFrames);
    expect(readListedFiles()).toEqual(["app.ts", "pushed.ts"]);
    expect(screen.getByText("Diff loaded.")).toBeTruthy();
  });

  it("returns focus to the files when a push after an unviewable diff lands", async () => {
    // The first push's diff will not load; the second push's stays in flight.
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(answerDiffUnavailable())
      .mockImplementation(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    const view = renderWait();
    view.showSpan(PUSHED_SPAN);
    const note = await screen.findByText("The diff is not viewable right now.");
    note.focus();

    view.showSpan(SECOND_PUSH_SPAN);

    await waitFor(() => {
      expect(readListedFiles()).toHaveLength(3);
    });
    act(runFrames);
    expect(document.activeElement).toBe(document.body);
    expect(screen.queryByText("Diff loaded.")).toBeNull();

    view.landDiff(SECOND_PUSH_SPAN, makeDiff(["src/app.ts", "src/pushed.ts"]));

    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByTestId("diff-files"));
    });
    act(runFrames);
    expect(screen.getByText("Diff loaded.")).toBeTruthy();
  });

  it("hands focus on when a second push fails under the kept files", async () => {
    // The first push's read times out, and so does the second's.
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(() => Promise.resolve(answerDiffTimeout())),
    );
    const view = renderWait();
    view.showSpan(PUSHED_SPAN);
    await screen.findByRole("button", { name: "Try again" });
    view.showSpan(SECOND_PUSH_SPAN);
    getListFilter()?.focus();

    const retry = await screen.findByRole("button", { name: "Try again" });
    await waitFor(() => {
      expect(document.activeElement).toBe(retry);
    });
  });

  it("returns the retry's focus to the retry a second push times out on", async () => {
    // Each read stays in flight until the test answers it.
    const answers: ((answer: Response) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(
        () =>
          new Promise<Response>((resolve) => {
            answers.push(resolve);
          }),
      ),
    );
    const view = renderWait();
    view.showSpan(PUSHED_SPAN);
    await waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.(answerDiffTimeout());
    const retry = await screen.findByRole("button", { name: "Try again" });
    retry.focus();

    view.showSpan(SECOND_PUSH_SPAN);
    await waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    expect(document.activeElement).toBe(document.body);
    answers[1]?.(answerDiffTimeout());

    const secondRetry = await screen.findByRole("button", {
      name: "Try again",
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(secondRetry);
    });
    expect(screen.queryByText("Diff loaded.")).toBeNull();
  });

  it("hands a dropped rail file's focus to the files the push lands", async () => {
    // The read of the pushed span stays in flight; the test lands its diff.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const view = renderWait();
    const row = within(getRail()).getByRole("button", { name: /util\.ts/ });
    row.focus();
    view.showSpan(PUSHED_SPAN);
    expect(document.activeElement).toBe(row);

    view.landDiff(PUSHED_SPAN, makeDiff(["docs/apps.md", "src/app.ts"]));

    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByTestId("diff-files"));
    });
    expect(row.isConnected).toBe(false);
    act(runFrames);
    expect(screen.getByText("Diff loaded.")).toBeTruthy();
  });

  it("hands a dropped file toggle's focus to the files the push lands", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const view = renderWait();
    const toggle = within(getListedFile(/util\.ts/)).getAllByRole("button")[0];
    toggle?.focus();
    view.showSpan(PUSHED_SPAN);
    expect(document.activeElement).toBe(toggle);

    view.landDiff(PUSHED_SPAN, makeDiff(["docs/apps.md", "src/app.ts"]));

    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByTestId("diff-files"));
    });
    act(runFrames);
    expect(screen.getByText("Diff loaded.")).toBeTruthy();
  });

  it("leaves focus on a file the pushed diff still holds", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const view = renderWait();
    const row = within(getRail()).getByRole("button", { name: /app\.ts/ });
    row.focus();
    view.showSpan(PUSHED_SPAN);

    view.landDiff(
      PUSHED_SPAN,
      makeDiff(["docs/apps.md", "src/util.ts", "src/app.ts", "src/pushed.ts"]),
    );

    await waitFor(() => {
      expect(readTreeFiles()).toHaveLength(4);
    });
    act(runFrames);
    expect(document.activeElement).toBe(row);
    expect(screen.queryByText("Diff loaded.")).toBeNull();
  });
});

describe("WaitCard file filter", () => {
  it("narrows the tree and the list to the paths that match", () => {
    renderWait();

    typeFilter("src/");

    expect(readTreeFiles()).toEqual(["app.ts", "util.ts"]);
    expect(readListedFiles()).toEqual(["src/app.ts", "src/util.ts"]);
  });

  it("counts the files left of the files changed", () => {
    renderWait();

    typeFilter("util");

    expect(within(getRail()).getByText("1 of 3 files")).toBeTruthy();
    expect(screen.getByTestId("diff-list-facts").textContent).toContain(
      "1 of 3 files",
    );
    expect(screen.getByTestId("files-tally").textContent).toBe("1 of 3 files");
  });

  it("announces no count while nothing is filtered", () => {
    renderWait();

    expect(screen.getByTestId("files-tally").textContent).toBe("");
    expect(screen.getByTestId("diff-list-facts").textContent).toContain(
      "3 files",
    );
  });

  it("says no file matches, in the rail and in the list", () => {
    renderWait();

    typeFilter(" nothing ");

    expect(screen.getByTestId("diff-list-facts").textContent).toBe(
      "0 of 3 files",
    );
    expect(within(getRail()).getByText("No file matches.")).toBeTruthy();
    expect(screen.getByText("No file matches “nothing”.")).toBeTruthy();
    expect(readListedFiles()).toEqual([]);
    expect(screen.queryByRole("button", { name: "Collapse all" })).toBeNull();
  });

  it("empties on Escape and keeps focus, then leaves on the next", () => {
    renderWait();
    const field = getRailFilter();
    field.focus();
    typeFilter("app");

    fireEvent.keyDown(field, { key: "Escape" });

    expect(field.value).toBe("");
    expect(document.activeElement).toBe(field);
    expect(readListedFiles()).toHaveLength(3);

    fireEvent.keyDown(field, { key: "Escape" });

    expect(document.activeElement).not.toBe(field);
  });

  it("clears from its button and hands focus back to the field", () => {
    renderWait();
    typeFilter("app");

    fireEvent.click(
      within(getRail()).getByRole("button", { name: "Clear filter" }),
    );

    expect(getRailFilter().value).toBe("");
    expect(document.activeElement).toBe(getRailFilter());
  });

  it("declares its slash key and shows it at rest", () => {
    renderWait();

    expect(getRailFilter().getAttribute("aria-keyshortcuts")).toBe("/");
    expect(within(getRail()).getByText("/")).toBeTruthy();
  });

  it("names no slash key while single-key shortcuts are off", () => {
    writeSingleKeyShortcutsOn(false);
    renderWait();

    expect(getRailFilter().hasAttribute("aria-keyshortcuts")).toBe(false);
    expect(within(getRail()).queryByText("/")).toBeNull();
  });

  it("puts the whole filter box inside the field's label", () => {
    renderWait();

    const box = getRailFilter().closest("label");

    expect(box?.contains(within(getRail()).getByText("/"))).toBe(true);
  });

  it("labels the field from its box, by id and by name", () => {
    renderWait();

    const field = getRailFilter();
    const box = field.closest("label");

    expect(field.id).not.toBe("");
    expect(box?.htmlFor).toBe(field.id);
    expect(within(getRail()).getByLabelText(FILTER_NAME)).toBe(field);
    expect(within(getRail()).getByText(FILTER_NAME).closest("label")).toBe(box);
  });

  it("opens every folder when a filter starts", () => {
    renderWait();
    fireEvent.click(within(getRail()).getByRole("button", { name: /^src/ }));
    expect(readTreeFiles()).toEqual(["docs/apps.md"]);

    typeFilter("util");

    expect(readTreeFiles()).toEqual(["util.ts"]);
  });

  it("folds and opens only the files the filter leaves", () => {
    renderWait();
    typeFilter("src/");

    fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
    typeFilter("");

    const expanded = screen
      .getAllByTestId("diff-file")
      .map((file) => file.dataset["state"]);
    expect(expanded).toEqual(["closed", "closed", "open"]);
  });

  it("brings the list's top back under the track when typed far down", () => {
    renderWait();
    const list = screen.getByTestId("diff-files");
    stubTop(list, -400);

    typeFilter("app");

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(list);
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "start",
      behavior: "instant",
    });
  });

  it("leaves the page where it is while the list's top is in view", () => {
    renderWait();
    stubTop(screen.getByTestId("diff-files"), 300);

    typeFilter("app");

    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe("WaitCard file keys", () => {
  it("focuses the filter on a slash and selects its text", () => {
    renderWait();
    typeFilter("src");

    pressPageKey("/");

    const field = getRailFilter();
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(3);
  });

  it("steps to the next and the previous file without moving focus", () => {
    renderWait();

    pressPageKey("j");

    expect(getCurrentTreeRow().textContent).toContain("util.ts");
    expect(scrollIntoView.mock.contexts[0]).toBe(getListedFile(/util\.ts/));
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "start",
      behavior: "instant",
    });
    expect(document.activeElement).toBe(document.body);

    pressPageKey("k");

    expect(getCurrentTreeRow().textContent).toContain("app.ts");
  });

  it("stays on the last file at the end of the list", () => {
    renderWait();

    pressPageKey("j");
    pressPageKey("j");
    pressPageKey("j");

    expect(getCurrentTreeRow().textContent).toContain("apps.md");
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it("lands a jump again on the frames after it, then stops", () => {
    renderWait();

    pressPageKey("j");
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    runFrames();

    const landed = new Set(scrollIntoView.mock.contexts);
    expect(landed).toEqual(new Set([getListedFile(/util\.ts/)]));
    expect(scrollIntoView.mock.calls.length).toBeGreaterThan(1);
    expect(pendingFrames.size).toBe(0);
  });

  it("drops a jump's later landings once the next jump starts", () => {
    renderWait();

    pressPageKey("j");
    pressPageKey("j");
    runFrames();

    expect(countLandingsOn(getListedFile(/util\.ts/))).toBe(1);
    expect(countLandingsOn(getListedFile(/apps\.md/))).toBeGreaterThan(1);
  });

  it("drops a jump's later landings once a filter is typed", () => {
    renderWait();
    pressPageKey("j");

    typeFilter("src");
    runFrames();

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("drops a jump's later landings when the page leaves", () => {
    renderWait();
    pressPageKey("j");

    cleanup();
    runFrames();

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("leaves a slash to the browser while the filter is unavailable", () => {
    renderWait(null);

    const leftToBrowser = fireEvent.keyDown(document.body, { key: "/" });

    expect(leftToBrowser).toBe(true);
  });

  it("takes the slash from the browser once it focuses the filter", () => {
    renderWait();

    const leftToBrowser = fireEvent.keyDown(document.body, { key: "/" });

    expect(leftToBrowser).toBe(false);
  });

  it("marks the first file again once a filter clears", () => {
    renderWait();
    pressPageKey("j");
    pressPageKey("j");
    expect(getCurrentTreeRow().textContent).toContain("apps.md");

    typeFilter("util");
    typeFilter("");

    expect(getCurrentTreeRow().textContent).toContain("app.ts");
  });

  it("steps between files with Caps Lock on", () => {
    renderWait();

    pressPageKey("J");
    expect(getCurrentTreeRow().textContent).toContain("util.ts");

    pressPageKey("K");
    expect(getCurrentTreeRow().textContent).toContain("app.ts");
  });

  it("steps among the files the filter leaves", () => {
    renderWait();
    typeFilter("app");

    pressPageKey("j");

    expect(getCurrentTreeRow().textContent).toContain("apps.md");
  });

  it("opens a collapsed file it steps to", () => {
    renderWait();
    fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));

    pressPageKey("j");

    expect(getListedFile(/util\.ts/).dataset["state"]).toBe("open");
    expect(getListedFile(/app\.ts/).dataset["state"]).toBe("closed");
  });

  it("leaves a key typed into the filter to the filter", () => {
    renderWait();

    fireEvent.keyDown(getRailFilter(), { key: "j" });
    fireEvent.keyDown(getRailFilter(), { key: "/" });

    expect(getCurrentTreeRow().textContent).toContain("app.ts");
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it.each(["metaKey", "ctrlKey", "altKey"] as const)(
    "leaves a key pressed with %s to the browser",
    (modifier) => {
      renderWait();

      pressPageKey("j", { [modifier]: true });
      pressPageKey("/", { [modifier]: true });

      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(document.body);
    },
  );

  it("moves on no key while single-key shortcuts are off", () => {
    writeSingleKeyShortcutsOn(false);
    renderWait();

    pressPageKey("j");
    pressPageKey("/");

    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });
});

describe("WaitCard picking a file in the rail", () => {
  it("scrolls the diff to the file and keeps focus on the tree", () => {
    renderWait();
    const row = within(getRail()).getByRole("button", { name: /util\.ts/ });
    row.focus();

    fireEvent.click(row);

    expect(scrollIntoView.mock.contexts[0]).toBe(getListedFile(/util\.ts/));
    expect(document.activeElement).toBe(row);
    expect(getCurrentTreeRow()).toBe(row);
  });

  it("opens a collapsed file the reader picks", () => {
    renderWait();
    fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));

    fireEvent.click(
      within(getRail()).getByRole("button", { name: /util\.ts/ }),
    );

    expect(getListedFile(/util\.ts/).dataset["state"]).toBe("open");
  });
});
