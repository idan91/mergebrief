// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeDiff } from "../changed-files/test-utils";
import type { FileDiffProps } from "./FileRow/FileDiff";
import { SpanDiffList } from "./test-utils";

const { rendersByPath } = vi.hoisted(() => ({
  rendersByPath: new Map<string, number>(),
}));

// The diff table stands in as a render counter: one render of a file's table
// is one render of its row.
vi.mock("./FileRow/FileDiff", () => ({
  FileDiff: ({ file }: FileDiffProps) => {
    rendersByPath.set(file.path, (rendersByPath.get(file.path) ?? 0) + 1);
    return null;
  },
}));

const SPAN = { base: "base1234", head: "head1234" };
const REPO_ID = "acme/widgets";
const PR_NUMBER = 7;

function renderList(paths: readonly string[]): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(
    ["pr-diff", REPO_ID, PR_NUMBER, SPAN.base, SPAN.head, "compare"],
    makeDiff(paths),
  );
  render(
    <QueryClientProvider client={client}>
      <SpanDiffList prNumber={PR_NUMBER} repoId={REPO_ID} span={SPAN} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  rendersByPath.clear();
});

describe("DiffList rendering", () => {
  it("isolates filenames from the truncation direction", () => {
    const names = [".gitignore", "__init__.py", "001_init.sql", "[slug].tsx"];
    renderList(names);
    for (const name of names) {
      expect(screen.getByText(name).closest("bdi")?.dir).toBe("ltr");
    }
  });

  it("re-renders only the file whose row was toggled", () => {
    renderList(["src/a.ts", "src/b.ts", "src/c.ts"]);
    const before = new Map(rendersByPath);
    const toggled = screen.getByRole("button", { name: /b\.ts/ });

    fireEvent.click(toggled);
    fireEvent.click(toggled);

    expect(rendersByPath.get("src/a.ts")).toBe(before.get("src/a.ts"));
    expect(rendersByPath.get("src/c.ts")).toBe(before.get("src/c.ts"));
    expect(rendersByPath.get("src/b.ts")).toBe(
      (before.get("src/b.ts") ?? 0) + 1,
    );
  });
});
