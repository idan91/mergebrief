// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { BottomSheet } from "@web/components/BottomSheet";
import { DiffSides, PassageKinds, type CombinedPassage } from "types";
import { ReviewSessionProvider } from "@web/features/review/session";
import { splitUnifiedDiffByFile } from "brief-core/chunk-layout";
import { expect, it, vi } from "vitest";

import { appI18n } from "@web/i18n/I18nProvider";
import { briefFixture, makeChunk } from "../../../test-utils/fixtures";
import { buildBriefViewModel } from "../../../model/utils/view-model";
import { CombinedInventory } from ".";
import { InventoryLinks } from "./InventoryLinks";
import { deriveInventory } from "./utils";

function searchFor(value: string) {
  const search = screen.getByRole("searchbox", { name: "Search this PR" });
  search.focus();
  fireEvent.change(search, { target: { value } });
  return search;
}

it("finds the last of 170 files without an explanation", () => {
  const paths = [
    "src/leak.ts",
    "src/leak.test.ts",
    ...Array.from({ length: 167 }, (_, index) => `icons/${index}.png`),
    "i18n/test/catalog.test.ts",
  ];
  const diff = paths.map((path) => `diff --git a/${path} b/${path}`).join("\n");
  const last = {
    ...makeChunk(),
    id: "last",
    file: "i18n/test/catalog.test.ts",
    addedRanges: [{ start: 42, end: 42 }],
  };
  const model = buildBriefViewModel({
    ...briefFixture,
    chunks: [...briefFixture.chunks, last],
  });
  const inventory = deriveInventory(appI18n.t, model, {
    patches: splitUnifiedDiffByFile(diff),
    complete: true,
  });
  const jump = vi.fn();
  render(
    <CombinedInventory
      inventory={inventory}
      jumpToGroup={vi.fn()}
      jumpToChunk={jump}
    />,
  );
  expect(screen.getByText("170 changed files")).toBeTruthy();
  searchFor("ic");
  const shared = screen.getByText("icons/165.png");
  searchFor("ico");
  expect(screen.getByText("icons/165.png")).toBe(shared);
  const search = searchFor("CATALOG.test");
  expect(screen.getByText("i18n/test/catalog.test.ts")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("1 result");
  expect(document.activeElement).toBe(search);
  fireEvent.click(screen.getByRole("button", { name: /After 42/ }));
  expect(jump).toHaveBeenCalledWith("last", expect.anything());
  fireEvent.keyDown(search, { key: "Escape" });
  expect(screen.getByText("170 changed files")).toBeTruthy();
});

it("shows eight group uses under one renamed file", () => {
  const changeGroups = Array.from({ length: 8 }, (_, index) => ({
    ...briefFixture.changeGroups[0]!,
    id: String(index),
    title: `Consumer ${index + 1}`,
  }));
  const chunks = changeGroups.map(({ id }) => ({
    ...makeChunk(),
    id: `chunk-${id}`,
    changeGroupId: id,
    addedRanges: [{ start: 12, end: 14 }],
  }));
  const model = buildBriefViewModel({ ...briefFixture, changeGroups, chunks });
  const patches = splitUnifiedDiffByFile(
    "diff --git a/old.ts b/src/a.ts\nrename from old.ts\nrename to src/a.ts",
  );
  const inventory = deriveInventory(appI18n.t, model, {
    patches,
    complete: true,
  });
  const jump = vi.fn();
  render(
    <CombinedInventory
      inventory={inventory}
      jumpToGroup={vi.fn()}
      jumpToChunk={jump}
    />,
  );
  searchFor("old.ts");
  expect(screen.getByText("src/a.ts")).toBeTruthy();
  expect(screen.getByText("8 uses")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: /Consumer/ })).toHaveLength(8);
  fireEvent.click(screen.getByRole("button", { name: /Consumer 8.*12.*14/ }));
  expect(jump).toHaveBeenCalledWith("chunk-7", expect.anything());
});

const first: CombinedPassage = {
  path: "legacy.ts",
  side: DiffSides.OLD,
  ref: "merge-base",
  kind: PassageKinds.CODE,
  hunk: 1,
  startId: 1,
  endId: 1,
  startLine: 20,
  endLine: 20,
  lines: ["before"],
};

const current = {
  mergeBaseSha: first.ref,
  headSha: briefFixture.pr.sha,
  answer: {
    lead: "Changed input",
    outcomes: [
      {
        id: "input",
        title: "Input validation",
        explanation: "Checks the input",
        first,
        related: [{ ...first, startLine: 21, endLine: 21 }],
        gaps: [],
      },
    ],
  },
};

it("keeps a flag-only file in the final group and phone search", () => {
  const model = buildBriefViewModel({
    ...briefFixture,
    unattributed: [
      {
        file: ".npmrc",
        addedRanges: [],
        removedRanges: [],
        riskSurface: ["changes-package-source"],
      },
      {
        file: "readme.md",
        addedRanges: [{ start: 60, end: 65 }],
        removedRanges: [{ start: 11, end: 11 }],
      },
    ],
  });
  const inventory = deriveInventory(appI18n.t, model, undefined, current);
  const jump = vi.fn();
  const close = vi.fn();
  const { unmount } = render(
    <InventoryLinks groups={inventory.overview} jumpToGroup={jump} />,
  );
  const remainder = screen.getByRole("button", {
    name: "Unattributed remainder",
  });
  fireEvent.click(remainder);
  expect(jump).toHaveBeenCalledWith(
    "unattributed-remainder",
    expect.anything(),
  );
  unmount();
  render(
    <ReviewSessionProvider briefId="test" model={model}>
      <BottomSheet
        label="This PR"
        closeLabel="Close"
        close={close}
        initialFocusSelector='input[type="search"]'
      >
        <CombinedInventory
          inventory={inventory}
          jumpToGroup={jump}
          jumpToChunk={jump}
        />
      </BottomSheet>
    </ReviewSessionProvider>,
  );
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  expect(screen.getByText(/file list is incomplete/)).toBeTruthy();
  searchFor("readme");
  expect(screen.getByText("Before 11 · After 60–65")).toBeTruthy();
  const search = searchFor(".npmrc");
  const flagged = screen.getByRole("button", {
    name: /Unattributed remainder.*Changes package source/,
  });
  expect(flagged.textContent).not.toMatch(/Before|After|Bug fix/);
  fireEvent.click(flagged);
  expect(jump).toHaveBeenLastCalledWith(
    model.groups.at(-1)?.chunks[0]?.id,
    expect.anything(),
  );
  fireEvent.keyDown(search, { key: "Escape" });
  expect(close).not.toHaveBeenCalled();
  fireEvent.keyDown(search, { key: "Escape" });
  expect(close).toHaveBeenCalledOnce();
});

it("keeps a copied binary file reachable by keyboard in the sheet", () => {
  const model = buildBriefViewModel(briefFixture);
  const patches = splitUnifiedDiffByFile(
    "diff --git a/icon.png b/next.png\ncopy from icon.png\ncopy to next.png\nBinary files a/icon.png and b/next.png differ",
  );
  const inventory = deriveInventory(appI18n.t, model, {
    patches,
    complete: false,
  });
  render(
    <BottomSheet label="This PR" closeLabel="Close" close={vi.fn()}>
      <CombinedInventory
        inventory={inventory}
        jumpToGroup={vi.fn()}
        jumpToChunk={vi.fn()}
      />
    </BottomSheet>,
  );
  searchFor("icon.png");
  const files = screen.getByRole("button", { name: "1 changed file" });
  expect(screen.getByText("Copied from icon.png")).toBeTruthy();
  expect(screen.getByText("Binary file")).toBeTruthy();
  files.focus();
  fireEvent.keyDown(files, { key: "Tab" });
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: /Expand the sheet/ }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
});
