// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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

import { intersectionObservers } from "@web/test/setup";
import { ChunkTokenStatuses, TokenizeModes } from "@web/utils/diffTokens/types";
import { makeDiff, makeFileDiff } from "../changed-files/test-utils";
import { OPEN_BY_DEFAULT_ROW_BUDGET } from "../files-reading/consts";
import {
  answerDiffTimeout,
  answerDiffUnavailable,
} from "../files-reading/test-utils";
import { COLOUR_MARGIN_PX } from "./consts";
import { SpanDiffList } from "./test-utils";

const COLOUR_ROOT_MARGIN = `${String(COLOUR_MARGIN_PX)}px 0px`;

const { requestSnippetTokens } = vi.hoisted(() => ({
  requestSnippetTokens: vi.fn(),
}));

vi.mock("@web/utils/diffTokens/client", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();

  return {
    ...actual,
    canTokenizeChunks: () => true,
    requestSnippetTokens,
    warmDiffTokenWorker: () => undefined,
  };
});

const SPAN = { base: "base1234", head: "head1234" };
const REPO_ID = "acme/widgets";
const PR_NUMBER = 7;
const SMALL_DIFF = makeDiff(["src/a.ts", "src/b.ts"]);
/** Two files whose rows together pass the open-by-default budget. */
const LARGE_DIFF = [
  makeFileDiff("src/a.ts", { added: OPEN_BY_DEFAULT_ROW_BUDGET }),
  makeFileDiff("src/b.ts", { added: 1 }),
].join("\n");

function stubClient(diff: string | undefined): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (diff !== undefined) {
    client.setQueryData(
      ["pr-diff", REPO_ID, PR_NUMBER, SPAN.base, SPAN.head, "compare"],
      diff,
    );
  }

  return client;
}

function renderList(diff: string | undefined): void {
  render(
    <QueryClientProvider client={stubClient(diff)}>
      <SpanDiffList prNumber={PR_NUMBER} repoId={REPO_ID} span={SPAN} />
    </QueryClientProvider>,
  );
}

function readFileRows(): HTMLElement[] {
  return screen
    .getAllByTestId("diff-file")
    .map((file) => within(file).getByRole("button"));
}

function readExpanded(): (string | null)[] {
  return readFileRows().map((row) => row.getAttribute("aria-expanded"));
}

/** Reports the file at `index` in the list as having come near the viewport. */
function bringFileNear(index: number): void {
  const watchers = intersectionObservers.filter(
    (record) => record.rootMargin === COLOUR_ROOT_MARGIN,
  );
  const entry = { isIntersecting: true };
  act(() => {
    watchers[index]?.callback(
      [entry as IntersectionObserverEntry],
      {} as IntersectionObserver,
    );
  });
}

beforeEach(() => {
  intersectionObservers.length = 0;
  requestSnippetTokens.mockReset();
  requestSnippetTokens.mockReturnValue({
    promise: Promise.resolve({ status: ChunkTokenStatuses.PLAIN }),
    cancel: () => undefined,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("DiffList", () => {
  it("opens every file of a diff within the row budget", () => {
    renderList(SMALL_DIFF);

    expect(readExpanded()).toEqual(["true", "true"]);
    expect(screen.getAllByRole("table")).toHaveLength(2);
  });

  it("starts every file collapsed past the row budget", () => {
    renderList(LARGE_DIFF);

    expect(readExpanded()).toEqual(["false", "false"]);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("names a file with a bidi override by a visible escape", () => {
    renderList(makeDiff(["src/‮txt.exe", "docs/שלום.md"]));

    const [docsRow, srcRow] = readFileRows();
    expect(srcRow?.textContent).toContain("src/[U+202E]txt.exe");
    expect(docsRow?.textContent).toContain("docs/שלום.md");
  });

  it("shows each path below the folder the files share", () => {
    renderList(makeDiff(["apps/web/src/a.ts", "apps/web/docs/b.md"]));

    const [docsRow, srcRow] = readFileRows();
    expect(srcRow?.textContent).toContain("src/a.ts");
    expect(srcRow?.textContent).not.toContain("apps/web");
    expect(docsRow?.textContent).toContain("docs/b.md");
  });

  it("lists the files in the order the folder tree holds them", () => {
    renderList(
      makeDiff(["src/z.ts", "README.md", "src/hooks/b.ts", "docs/a.md"]),
    );

    const names = readFileRows().map((row) => row.textContent);
    expect(names.map((name) => name.replace(/\+1$/, ""))).toEqual([
      "src/hooks/b.ts",
      "src/z.ts",
      "docs/a.md",
      "README.md",
    ]);
  });

  it("ties an open row to the diff it controls", () => {
    renderList(SMALL_DIFF);

    const [first] = readFileRows();
    const controlled = first?.getAttribute("aria-controls") ?? "";
    const well = document.getElementById(controlled);
    expect(well === null ? null : within(well).getByRole("table")).toBeTruthy();
  });

  it("drops the tie once the row is collapsed", () => {
    renderList(SMALL_DIFF);
    const [first] = readFileRows();
    if (first === undefined) {
      throw new Error("no file row was rendered");
    }

    fireEvent.click(first);

    expect(first.getAttribute("aria-expanded")).toBe("false");
    expect(first.hasAttribute("aria-controls")).toBe(false);
    expect(screen.getAllByRole("table")).toHaveLength(1);
  });

  it("keeps a diff's own scroller out of the tab order", () => {
    renderList(SMALL_DIFF);

    const scrollers = screen
      .getAllByRole("table")
      .map((table) => table.parentElement?.getAttribute("tabindex"));
    expect(scrollers).toEqual(["-1", "-1"]);
  });

  it("captions each diff with its file", () => {
    renderList(SMALL_DIFF);

    expect(screen.getByRole("table", { name: /src\/a\.ts/ })).toBeTruthy();
    expect(screen.getAllByRole("columnheader")).toHaveLength(6);
  });

  it("marks a file the PR adds", () => {
    const added = [
      "diff --git a/src/new.ts b/src/new.ts",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/src/new.ts",
      "@@ -0,0 +1,1 @@",
      "+const a = 1;",
    ].join("\n");
    renderList(added);

    const [row] = readFileRows();
    expect(row?.textContent).toContain("New file");
  });

  it("counts the files, the shared folder and the changed lines", () => {
    const diff = [
      makeFileDiff("apps/web/src/a.ts", { added: 3, removed: 1 }),
      makeFileDiff("apps/web/docs/b.md", { added: 2 }),
    ].join("\n");
    renderList(diff);

    const facts = screen.getByTestId("diff-list-facts").textContent;
    expect(facts).toContain("2 files");
    expect(facts).toContain("apps/web");
    expect(facts).toContain("+5");
    expect(facts).toContain("−1");
  });
});

const BINARY_FILE_DIFF = [
  "diff --git a/art/logo.png b/art/logo.png",
  "new file mode 100644",
  "Binary files /dev/null and b/art/logo.png differ",
].join("\n");

describe("DiffList on a file with no hunk", () => {
  it("says the file has no lines to show instead of an empty table", () => {
    renderList([BINARY_FILE_DIFF, makeFileDiff("src/a.ts")].join("\n"));

    const [binary] = screen.getAllByTestId("diff-file");
    expect(binary?.textContent).toContain("No line changes to show.");
    expect(screen.getAllByRole("table")).toHaveLength(1);
  });
});

describe("DiffList expand and collapse all", () => {
  it("collapses every file, then offers to expand them", () => {
    renderList(SMALL_DIFF);

    fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));

    expect(readExpanded()).toEqual(["false", "false"]);
    expect(screen.getByRole("button", { name: "Expand all" })).toBeTruthy();
  });

  it("expands every file of a diff past the budget", () => {
    renderList(makeDiffPastBudget());

    fireEvent.click(screen.getByRole("button", { name: "Expand all" }));

    expect(readExpanded()).toEqual(["true", "true", "true"]);
    expect(screen.getByRole("button", { name: "Collapse all" })).toBeTruthy();
  });

  it("offers to expand all once one file is collapsed", () => {
    renderList(SMALL_DIFF);
    const [first] = readFileRows();
    if (first === undefined) {
      throw new Error("no file row was rendered");
    }

    fireEvent.click(first);
    fireEvent.click(screen.getByRole("button", { name: "Expand all" }));

    expect(readExpanded()).toEqual(["true", "true"]);
  });

  /**
   * Past the budget by file count alone, so expanding all renders small
   * tables: jsdom is slow on a table of thousands of rows.
   */
  function makeDiffPastBudget(): string {
    const perFile = Math.ceil(OPEN_BY_DEFAULT_ROW_BUDGET / 3);
    return ["src/a.ts", "src/b.ts", "src/c.ts"]
      .map((path) => makeFileDiff(path, { added: perFile }))
      .join("\n");
  }
});

function stubTop(element: HTMLElement | undefined, top: number): void {
  if (element === undefined) {
    throw new Error("no element to place");
  }
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, top, 0, 0),
  );
}

describe("DiffList collapsing a file from its row", () => {
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    scrollIntoView.mockReset();
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  it("lands the file under the track when its row had pinned", () => {
    renderList(SMALL_DIFF);
    const [file] = screen.getAllByTestId("diff-file");
    const [row] = readFileRows();
    stubTop(file, -640);
    stubTop(row, 52);

    fireEvent.click(row as HTMLElement);

    expect(readExpanded()).toEqual(["false", "true"]);
    expect(scrollIntoView.mock.contexts).toEqual([file]);
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "start",
      behavior: "instant",
    });
  });

  it("scrolls nowhere when the row sat at the top of its file", () => {
    renderList(SMALL_DIFF);
    const [file] = screen.getAllByTestId("diff-file");
    const [row] = readFileRows();
    stubTop(file, 300);
    stubTop(row, 300);

    fireEvent.click(row as HTMLElement);

    expect(readExpanded()).toEqual(["false", "true"]);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("scrolls nowhere when a row opens its file", () => {
    renderList(LARGE_DIFF);
    const [file] = screen.getAllByTestId("diff-file");
    const [row] = readFileRows();
    stubTop(file, -640);
    stubTop(row, 52);

    fireEvent.click(row as HTMLElement);

    expect(readExpanded()).toEqual(["true", "false"]);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe("DiffList colour requests", () => {
  it("asks for tokens once per open file near the viewport", () => {
    renderList(SMALL_DIFF);

    bringFileNear(0);
    bringFileNear(1);

    expect(requestSnippetTokens).toHaveBeenCalledTimes(2);
  });

  it("asks for nothing while every file is collapsed", () => {
    renderList(LARGE_DIFF);

    bringFileNear(0);
    bringFileNear(1);

    expect(requestSnippetTokens).not.toHaveBeenCalled();
  });

  it("asks once for the file the reader expands", () => {
    renderList(LARGE_DIFF);
    const [, second] = readFileRows();
    if (second === undefined) {
      throw new Error("no second file row was rendered");
    }

    bringFileNear(0);
    bringFileNear(1);
    fireEvent.click(second);

    expect(requestSnippetTokens).toHaveBeenCalledTimes(1);
    expect(requestSnippetTokens.mock.calls[0]?.[0]).toMatchObject({
      filePath: "src/b.ts",
      mode: TokenizeModes.HUNK,
    });
  });

  it("holds an open file's colour until it nears the viewport", () => {
    renderList(SMALL_DIFF);

    expect(requestSnippetTokens).not.toHaveBeenCalled();

    bringFileNear(1);

    expect(requestSnippetTokens).toHaveBeenCalledTimes(1);
    expect(requestSnippetTokens.mock.calls[0]?.[0]).toMatchObject({
      filePath: "src/b.ts",
    });
  });
});

describe("DiffList before and without a diff", () => {
  it("says the diff is loading until it arrives", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    renderList(undefined);

    expect(screen.getByText("Loading the diff…")).toBeTruthy();
    expect(screen.queryByTestId("diff-file")).toBeNull();
  });

  it("says the diff is not viewable when it holds no file", () => {
    renderList("");

    expect(
      screen.getByText("The diff is not viewable right now."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Expand all" })).toBeNull();
  });
});

describe("DiffList on a diff GitHub did not render in time", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
  });

  it("says GitHub was slow and loads the diff on retry", async () => {
    fetchMock
      .mockResolvedValueOnce(answerDiffTimeout())
      .mockResolvedValueOnce(new Response(makeDiff(["src/a.ts"])));
    renderList(undefined);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("GitHub took too long");
    const button = screen.getByRole("button", { name: "Try again" });
    button.focus();
    fireEvent.click(button);

    expect(await screen.findByTestId("diff-file")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement?.textContent).toContain("src/a.ts");
    expect(document.activeElement?.getAttribute("tabindex")).toBe("-1");
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Diff loaded."),
    );
  });

  it("keeps focus on the button when the retry times out again", async () => {
    fetchMock
      .mockResolvedValueOnce(answerDiffTimeout())
      .mockResolvedValueOnce(answerDiffTimeout());
    renderList(undefined);
    const button = await screen.findByRole("button", { name: "Try again" });
    button.focus();

    fireEvent.click(button);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Try again" })).toBe(button),
    );
    expect(document.activeElement).toBe(button);
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("returns focus to the retry when a slow retry times out again", async () => {
    let answerRetry: (answer: Response) => void = () => {};
    const slowRetry = new Promise<Response>((resolve) => {
      answerRetry = resolve;
    });
    fetchMock
      .mockResolvedValueOnce(answerDiffTimeout())
      .mockReturnValueOnce(slowRetry);
    renderList(undefined);
    const button = await screen.findByRole("button", { name: "Try again" });
    button.focus();

    fireEvent.click(button);
    // The retry is in flight long enough for the notice to leave the page.
    await screen.findByText("Loading the diff…");
    expect(document.activeElement).toBe(document.body);
    answerRetry(answerDiffTimeout());

    const secondButton = await screen.findByRole("button", {
      name: "Try again",
    });
    await waitFor(() => expect(document.activeElement).toBe(secondButton));
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("moves focus to the note when the retry fails otherwise", async () => {
    fetchMock
      .mockResolvedValueOnce(answerDiffTimeout())
      .mockResolvedValueOnce(answerDiffUnavailable());
    renderList(undefined);
    const button = await screen.findByRole("button", { name: "Try again" });
    button.focus();

    fireEvent.click(button);

    const note = await screen.findByText("The diff is not viewable right now.");
    expect(document.activeElement).toBe(note);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "The diff did not load.",
      ),
    );
  });
});
