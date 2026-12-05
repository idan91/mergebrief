// @vitest-environment jsdom
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { formatDisplayPath } from "brief-core/hidden-chars";
import { I18nProvider } from "../../../../../../i18n/I18nProvider";

import {
  compileStylesheet,
  parseCompiledRules,
  resolveInheritedDeclaration,
  scopeCompiledRules,
} from "@web/test/compiled-css";
import { deriveChangedFiles } from "../changed-files";
import { makeFileDiff } from "../changed-files/test-utils";
import { buildFileTree, readSharedRoot } from "../changed-files/tree";
import type { FileTreeNode } from "../changed-files/types";
import fileStyles from "./TreeFile/TreeFile.module.scss";
import treeStyles from "./FileTree.module.scss";
import type { BlockEdges } from "./types";
import { FileTree, type FileTreeProps } from ".";

const { rendersByText } = vi.hoisted(() => ({
  rendersByText: new Map<string, number>(),
}));

// The name formatter stands in as a render counter: a file row formats its
// name once per render.
vi.mock("brief-core/hidden-chars", async (importOriginal) => {
  const actual = await importOriginal<{
    formatDisplayPath: typeof formatDisplayPath;
  }>();

  return {
    ...actual,
    formatDisplayPath: (text: string) => {
      rendersByText.set(text, (rendersByText.get(text) ?? 0) + 1);
      return actual.formatDisplayPath(text);
    },
  };
});

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const MAIN = "src/app/main.ts";
const UTIL = "src/app/util.ts";
const KBD = "src/lib/Kbd/index.tsx";
const OTHER = "src/lib/other.ts";
const NO_FOLDERS: ReadonlySet<string> = new Set();

/** A callback with one identity across renders, as a parent's would be. */
function ignorePath(): void {}

function ignoreRelease(): void {}

/** Two folders below `src`: `app` with two files, `lib` with one file and a lone-file folder folded into its row. */
function makeNodes(paths: readonly string[] = [MAIN, UTIL, KBD, OTHER]) {
  const diff = paths
    .map((path) => {
      if (path === MAIN) {
        return makeFileDiff(path, { added: 3, removed: 1 });
      }
      return makeFileDiff(path, { added: 2 });
    })
    .join("\n");
  const files = deriveChangedFiles(diff);

  return buildFileTree(files, readSharedRoot(files));
}

const NODES: readonly FileTreeNode[] = makeNodes();

function makeTree(overrides: Partial<FileTreeProps> = {}) {
  return (
    <I18nProvider>
      <FileTree
        closedFolders={overrides.closedFolders ?? NO_FOLDERS}
        current={overrides.current}
        nodes={overrides.nodes ?? NODES}
        onPickFile={overrides.onPickFile ?? ignorePath}
        onReleaseFocus={overrides.onReleaseFocus ?? ignoreRelease}
        onToggleFolder={overrides.onToggleFolder ?? ignorePath}
      />
    </I18nProvider>
  );
}

function getRow(name: RegExp): HTMLElement {
  return screen.getByRole("button", { name });
}

function readScopedRules(file: string, styles: typeof treeStyles) {
  const path = join(TEST_DIR, file);
  const rules = parseCompiledRules(compileStylesheet(path));
  return scopeCompiledRules(rules, styles);
}

function compileTreeRules() {
  return [
    ...readScopedRules("FileTree.module.scss", treeStyles),
    ...readScopedRules("TreeFile/TreeFile.module.scss", fileStyles),
  ];
}

const SCROLLER_EDGES: BlockEdges = { top: 100, bottom: 300 };

/** Places the scroller at fixed edges and the current row at the given ones: jsdom lays nothing out. */
function stubRowEdges(currentRow: BlockEdges) {
  return vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(function measure(this: HTMLElement) {
      const isCurrentRow = this.getAttribute("aria-current") === "true";
      const edges = isCurrentRow ? currentRow : SCROLLER_EDGES;
      return new DOMRect(0, edges.top, 0, edges.bottom - edges.top);
    });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  rendersByText.clear();
});

describe("FileTree folders", () => {
  it("calls back with the folder's path when a folder row is pressed", () => {
    const onToggleFolder = vi.fn();
    render(makeTree({ onToggleFolder }));

    fireEvent.click(getRow(/^app/));

    expect(onToggleFolder).toHaveBeenCalledWith("app");
  });

  it("mounts none of a closed folder's files", () => {
    render(makeTree({ closedFolders: new Set(["app"]) }));

    expect(screen.queryByRole("button", { name: /main\.ts/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /util\.ts/ })).toBeNull();
    expect(getRow(/other\.ts/)).toBeTruthy();
  });

  it("states each folder's open or closed state on its row", () => {
    render(makeTree({ closedFolders: new Set(["app"]) }));

    expect(getRow(/^app/).getAttribute("aria-expanded")).toBe("false");
    expect(getRow(/^lib/).getAttribute("aria-expanded")).toBe("true");
  });

  it("shows a folder's file count and names it with its unit", () => {
    render(makeTree());

    const folder = getRow(/^app.*2 files$/);
    const visible = within(folder).getByText("2");

    expect(visible.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("FileTree rows sharing a path", () => {
  it("keys a file and the folder that takes its name apart", () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const nodes = makeNodes([
      "bin/tool",
      "bin/tool/first.ts",
      "bin/tool/second.ts",
      "src/main.ts",
    ]);

    render(makeTree({ nodes }));

    const named = screen
      .getAllByRole("button")
      .filter((row) => row.textContent.startsWith("tool"));

    expect(named.map((row) => row.hasAttribute("aria-expanded"))).toEqual([
      true,
      false,
    ]);
    expect(report).not.toHaveBeenCalled();
  });
});

describe("FileTree files", () => {
  it("marks the file the reader is on and no other", () => {
    render(makeTree({ current: UTIL }));

    const marked = screen
      .getAllByRole("button")
      .filter((row) => row.getAttribute("aria-current") === "true");

    expect(marked).toEqual([getRow(/util\.ts/)]);
  });

  it("calls back with the full path of a picked file", () => {
    const onPickFile = vi.fn();
    render(makeTree({ onPickFile }));

    fireEvent.click(getRow(/main\.ts/));

    expect(onPickFile).toHaveBeenCalledWith(MAIN);
  });

  it("calls back with the full path of a file folded with its folder", () => {
    const onPickFile = vi.fn();
    render(makeTree({ onPickFile }));
    const row = getRow(/index\.tsx/);

    fireEvent.click(row);

    expect(row.textContent).toContain("Kbd/index.tsx");
    expect(onPickFile).toHaveBeenCalledWith(KBD);
  });

  it("shows a file's added and removed counts", () => {
    render(makeTree());

    const row = getRow(/main\.ts/);

    expect(within(row).getByText("+3")).toBeTruthy();
    expect(within(row).getByText("−1")).toBeTruthy();
  });

  it("omits a zero count", () => {
    render(makeTree());

    const row = getRow(/util\.ts/);

    expect(within(row).getByText("+2")).toBeTruthy();
    expect(within(row).queryByText(/−/)).toBeNull();
  });

  it("names a file with a bidi override by a visible escape", () => {
    render(makeTree({ nodes: makeNodes(["src/a/‮txt.exe", "src/b/c.ts"]) }));

    expect(getRow(/txt\.exe/).textContent).toContain("[U+202E]txt.exe");
  });

  it("truncates a long name on one line and keeps the counts whole", () => {
    const rules = compileTreeRules();
    render(makeTree());
    const row = getRow(/main\.ts/);
    const name = within(row).getByText("main.ts");
    const counts = within(row).getByText("+3").parentElement;

    expect(resolveInheritedDeclaration(row, rules, "block-size")).toBe(
      "var(--wait-tree-row-h)",
    );
    expect(resolveInheritedDeclaration(name, rules, "white-space")).toBe(
      "nowrap",
    );
    expect(resolveInheritedDeclaration(name, rules, "overflow")).toBe("hidden");
    expect(resolveInheritedDeclaration(name, rules, "text-overflow")).toBe(
      "ellipsis",
    );
    expect(resolveInheritedDeclaration(name, rules, "max-inline-size")).toBe(
      "100%",
    );
    expect(counts).not.toBeNull();
    expect(resolveInheritedDeclaration(counts as Element, rules, "flex")).toBe(
      "none",
    );
  });

  it("lets the folded folders give way before the name does", () => {
    const rules = compileTreeRules();
    render(makeTree());
    const row = getRow(/index\.tsx/);
    const prefix = within(row).getByText("Kbd/");
    const name = within(row).getByText("index.tsx");

    expect(resolveInheritedDeclaration(prefix, rules, "flex")).toBe(
      "0 1000 auto",
    );
    expect(resolveInheritedDeclaration(prefix, rules, "text-overflow")).toBe(
      "ellipsis",
    );
    expect(resolveInheritedDeclaration(name, rules, "flex")).toBe("0 1 auto");
  });

  it("never squeezes the folded folders under their first characters", () => {
    const rules = compileTreeRules();
    render(makeTree());
    const prefix = within(getRow(/index\.tsx/)).getByText("Kbd/");

    expect(prefix.style.getPropertyValue("--prefix-floor")).toBe("4");
    expect(resolveInheritedDeclaration(prefix, rules, "min-inline-size")).toBe(
      "calc(var(--prefix-floor) * 1ch)",
    );
  });
});

describe("FileTree row ink", () => {
  it("lets a hovered file row take the hover ink over its own", () => {
    const inked = compileTreeRules()
      .filter((rule) => rule.declarations.has("color"))
      .map((rule) => rule.selectors.join(", "));
    const fileInk = inked.findIndex((selector) =>
      selector.includes("data-variant"),
    );
    const hoverInk = inked.findIndex((selector) => selector.includes(":hover"));

    expect(fileInk).toBeGreaterThan(-1);
    expect(hoverInk).toBeGreaterThan(fileInk);
  });
});

describe("FileTree following the reader", () => {
  it("scrolls its own scroller to a current row past its edge", () => {
    const { rerender } = render(makeTree({ current: MAIN }));
    stubRowEdges({ top: 320, bottom: 348 });

    rerender(makeTree({ current: UTIL }));

    expect(screen.getByTestId("file-tree").scrollTop).toBe(48);
  });

  it("does not scroll again while the same file stays current", () => {
    const { rerender } = render(makeTree({ current: MAIN }));
    stubRowEdges({ top: 320, bottom: 348 });

    rerender(makeTree({ current: MAIN, closedFolders: new Set(["lib"]) }));

    expect(screen.getByTestId("file-tree").scrollTop).toBe(0);
  });

  it("stays put when the folder holding the current file reopens", () => {
    const { rerender } = render(
      makeTree({ current: MAIN, closedFolders: new Set(["app"]) }),
    );
    stubRowEdges({ top: 320, bottom: 348 });

    rerender(makeTree({ current: MAIN }));

    expect(getRow(/main\.ts/).getAttribute("aria-current")).toBe("true");
    expect(screen.getByTestId("file-tree").scrollTop).toBe(0);
  });

  it("scrolls to the current row it opens on", () => {
    const edges = stubRowEdges({ top: 320, bottom: 348 });

    render(makeTree({ current: UTIL }));

    expect(edges).toHaveBeenCalled();
    expect(screen.getByTestId("file-tree").scrollTop).toBe(48);
  });

  it("re-renders only the rows a change of current file touches", () => {
    const { rerender } = render(makeTree({ current: MAIN }));
    const before = new Map(rendersByText);

    rerender(makeTree({ current: UTIL }));

    expect(rendersByText.get("main.ts")).toBe((before.get("main.ts") ?? 0) + 1);
    expect(rendersByText.get("util.ts")).toBe((before.get("util.ts") ?? 0) + 1);
    expect(rendersByText.get("index.tsx")).toBe(before.get("index.tsx"));
    expect(rendersByText.get("other.ts")).toBe(before.get("other.ts"));
  });
});
