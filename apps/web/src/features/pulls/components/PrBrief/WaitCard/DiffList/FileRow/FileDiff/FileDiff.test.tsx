// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DiffViews, type DiffView } from "@web/components/DiffRows/types";
import { I18nProvider } from "@web/i18n/I18nProvider";
import {
  ChunkTokenStatuses,
  type ChunkTokensState,
  type RowTokenMap,
} from "@web/utils/diffTokens/types";
import { deriveChangedFiles } from "../../../changed-files";
import { FileDiff } from ".";

const tokenState = vi.hoisted((): { current: ChunkTokensState } => ({
  current: { status: "plain" },
}));

vi.mock("@web/hooks/useSnippetTokens", () => ({
  useSnippetTokens: () => tokenState.current,
}));

const PATCH = [
  "diff --git a/src/total.ts b/src/total.ts",
  "--- a/src/total.ts",
  "+++ b/src/total.ts",
  "@@ -1,2 +1,2 @@",
  " export {};",
  "-const total = 1;",
  "+const total = 2;",
].join("\n");
const DELETED_ROW = 2;
const ADDED_ROW = 3;
/** The worker's tokens for the changed pair: only the number differs. */
const TOKENS: RowTokenMap = new Map([
  [
    DELETED_ROW,
    [
      { text: "const total = ", classId: 0 },
      { text: "1", classId: 1 },
      { text: ";", classId: 0 },
    ],
  ],
  [
    ADDED_ROW,
    [
      { text: "const total = ", classId: 0 },
      { text: "2", classId: 1 },
      { text: ";", classId: 0 },
    ],
  ],
]);

function renderFileDiff(view: DiffView): void {
  const [file] = deriveChangedFiles(PATCH);
  if (file === undefined) {
    throw new Error("the patch holds one file");
  }
  render(
    <I18nProvider>
      <FileDiff colour file={file} view={view} />
    </I18nProvider>,
  );
}

/** jsdom lays nothing out, so a test states where the diff sits and how tall it is. */
const ESTIMATED_HEIGHT = 398;
const MEASURED_HEIGHT = 415;

function stubLayout(top: number): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function measure(this: HTMLElement) {
      const measured = this.tagName === "TABLE";
      const height = measured ? MEASURED_HEIGHT : ESTIMATED_HEIGHT;
      return new DOMRect(0, top, window.innerWidth, height);
    },
  );
}

function readReservedHeight(): string | undefined {
  const scroller = screen.getByRole("table").parentElement;
  return scroller?.style.getPropertyValue("--file-diff-reserved-size");
}

function readEmphasis(): (string | null)[] {
  return screen.queryAllByTestId("diff-emphasis").map((run) => run.textContent);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  tokenState.current = { status: ChunkTokenStatuses.PLAIN };
});

describe("FileDiff changed characters", () => {
  it("marks what changed inside a paired line in the unified view", () => {
    tokenState.current = {
      status: ChunkTokenStatuses.READY,
      tokensByRow: TOKENS,
    };

    renderFileDiff(DiffViews.UNIFIED);

    expect(readEmphasis()).toEqual(["1", "2"]);
  });

  it("marks the same characters on each side of the split view", () => {
    tokenState.current = {
      status: ChunkTokenStatuses.READY,
      tokensByRow: TOKENS,
    };

    renderFileDiff(DiffViews.SPLIT);

    expect(screen.getByRole("table").dataset["view"]).toBe(DiffViews.SPLIT);
    expect(readEmphasis()).toEqual(["1", "2"]);
  });

  it("marks nothing while the rows are plain", () => {
    renderFileDiff(DiffViews.UNIFIED);

    expect(readEmphasis()).toEqual([]);
  });
});

describe("FileDiff waiting on its colours", () => {
  it("marks the table as waiting while its colours are on their way", () => {
    tokenState.current = { status: ChunkTokenStatuses.PENDING };

    renderFileDiff(DiffViews.UNIFIED);

    expect(screen.getByRole("table").dataset["state"]).toBe("pending");
  });

  it("drops the mark once the colours land", () => {
    tokenState.current = {
      status: ChunkTokenStatuses.READY,
      tokensByRow: TOKENS,
    };

    renderFileDiff(DiffViews.UNIFIED);

    expect(screen.getByRole("table").dataset["state"]).toBeUndefined();
  });

  it("carries no mark on rows that stay plain", () => {
    renderFileDiff(DiffViews.UNIFIED);

    expect(screen.getByRole("table").dataset["state"]).toBeUndefined();
  });
});

describe("FileDiff reserving its height", () => {
  it("reserves its measured height when it mounts on screen", () => {
    stubLayout(0);

    renderFileDiff(DiffViews.UNIFIED);

    expect(readReservedHeight()).toBe("415px");
  });

  it("keeps its row estimate when it mounts below the screen", () => {
    stubLayout(window.innerHeight);

    renderFileDiff(DiffViews.UNIFIED);

    expect(readReservedHeight()).toBe("");
  });

  it("keeps its row estimate when it mounts above the screen", () => {
    stubLayout(-ESTIMATED_HEIGHT);

    renderFileDiff(DiffViews.UNIFIED);

    expect(readReservedHeight()).toBe("");
  });
});
