// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { DiffHead } from ".";

afterEach(cleanup);

const FILE = "src/app.ts";

function renderInTable(head: ReactElement): HTMLElement {
  return render(<table>{head}</table>).container;
}

function readCaption(file: string): string | null {
  const table = renderInTable(<DiffHead file={file} split={false} />);
  return table.querySelector("caption")?.textContent ?? null;
}

function readHeaders(head: ReactElement): (string | null)[] {
  const headers = renderInTable(head).querySelectorAll("th");
  return Array.from(headers, (header) => header.textContent);
}

function countColumns(head: ReactElement): number {
  return renderInTable(head).querySelectorAll("col").length;
}

function countCodeColumnsBesideMarks(head: ReactElement): number {
  return renderInTable(head).querySelectorAll("col[data-beside-rail]").length;
}

describe("DiffHead", () => {
  it("captions a path with a bidi override by a visible escape", () => {
    expect(readCaption("src/‮txt.exe")).toBe("Diff for src/[U+202E]txt.exe");
  });

  it("captions an RTL path as it is", () => {
    expect(readCaption("docs/שלום.md")).toBe("Diff for docs/שלום.md");
  });
});

describe("DiffHead columns", () => {
  it("heads a unified table with its two numbers and its content", () => {
    const headers = readHeaders(<DiffHead file={FILE} split={false} />);

    expect(headers).toEqual(["Old line", "New line", "Content"]);
  });

  it("heads each side of a split table with its number and its content", () => {
    const headers = readHeaders(<DiffHead file={FILE} split />);

    expect(headers).toEqual([
      "Old line",
      "Removed content",
      "New line",
      "Added content",
    ]);
  });

  it("sizes a split table's four columns", () => {
    expect(countColumns(<DiffHead file={FILE} split />)).toBe(4);
  });

  it("leaves a unified table's columns to its cells", () => {
    expect(countColumns(<DiffHead file={FILE} split={false} />)).toBe(0);
  });
});

describe("DiffHead revision column", () => {
  it("names the revision column ahead of each side while marks are drawn", () => {
    const headers = readHeaders(
      <DiffHead file={FILE} revisionColumn={{ named: true }} split />,
    );

    expect(headers).toEqual([
      "Revision",
      "Old line",
      "Removed content",
      "Revision, new side",
      "New line",
      "Added content",
    ]);
  });

  it("keeps the revision header empty and hidden with no marks drawn", () => {
    const table = renderInTable(
      <DiffHead file={FILE} revisionColumn={{ named: false }} split={false} />,
    );
    const first = table.querySelector("th");

    expect(first?.textContent).toBe("");
    expect(first?.getAttribute("aria-hidden")).toBe("true");
  });

  it("sizes a column for the marks ahead of each side of a split table", () => {
    const columns = countColumns(
      <DiffHead file={FILE} revisionColumn={{ named: false }} split />,
    );

    expect(columns).toBe(6);
  });

  it("marks both code columns as beside the marks, which narrows them", () => {
    const beside = countCodeColumnsBesideMarks(
      <DiffHead file={FILE} revisionColumn={{ named: false }} split />,
    );

    expect(beside).toBe(2);
  });

  it("marks no code column with no marks drawn", () => {
    expect(countCodeColumnsBesideMarks(<DiffHead file={FILE} split />)).toBe(0);
  });
});
