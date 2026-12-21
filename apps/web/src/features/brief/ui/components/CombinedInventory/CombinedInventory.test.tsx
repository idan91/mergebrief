// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MediaKinds, type MediaKey } from "brief-core/media";
import { SummaryMediaPositions } from "brief-core/types";
import { BottomSheet } from "@web/components/BottomSheet";
import {
  DiffSides,
  DispositionDecisions,
  PassageKinds,
  type CombinedPassage,
} from "types";
import {
  ReviewSessionProvider,
  emptySessionPayload,
} from "@web/features/review/session";
import { splitUnifiedDiffByFile } from "brief-core/chunk-layout";
import { expect, it, vi } from "vitest";

import { appI18n } from "@web/i18n/I18nProvider";
import {
  briefFixture,
  makeChunk,
  makeCombinedResult,
} from "../../../test-utils/fixtures";
import { buildBriefViewModel } from "../../../model/utils/view-model";
import { summarizeProgress } from "../../utils/progress";
import { Masthead } from "../BriefView/Masthead";
import { CombinedInventory } from ".";
import { InventoryLinks } from "./InventoryLinks";
import { InventoryMedia } from "./InventoryMedia";
import { OutcomeWarnings } from "./OutcomeWarnings";
import type { Inventory } from "./types";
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

it("links a flag once on its old side and keeps other groups searchable", () => {
  const changeGroups = [
    ...briefFixture.changeGroups,
    {
      ...briefFixture.changeGroups[0]!,
      id: "copy",
      title: "Edit hint",
      summary: "Shorten the placeholder",
    },
  ];
  const chunks = [
    {
      ...makeChunk(),
      id: "old",
      removedRanges: [{ start: 20, end: 21 }],
      riskSurface: ["no-tests"],
    },
    {
      ...makeChunk(),
      id: "new",
      changeGroupId: "copy",
      addedRanges: [{ start: 20, end: 21 }],
      riskSurface: ["touches-auth"],
    },
  ];
  const model = buildBriefViewModel({ ...briefFixture, changeGroups, chunks });
  const patches = splitUnifiedDiffByFile(
    "diff --git a/legacy.ts b/src/a.ts\nrename from legacy.ts\nrename to src/a.ts\n@@ -20,2 +20,2 @@",
  );
  const inventory = deriveInventory(
    appI18n.t,
    model,
    { patches, complete: true },
    current,
  );
  const jump = vi.fn();
  const groupJump = vi.fn();
  const session = {
    ...emptySessionPayload(),
    dispositions: [
      {
        filePath: "src/a.ts",
        attribute: "no-tests",
        regionStart: 20,
        regionEnd: 21,
        decision: DispositionDecisions.DISMISSED,
        reason: "Covered",
      },
    ],
  };
  const renderReader = (shown: Inventory) => (
    <ReviewSessionProvider briefId="test" model={model} session={session}>
      <OutcomeWarnings inventory={shown} outcomeId="input" jumpToChunk={jump} />
      <CombinedInventory
        inventory={shown}
        jumpToGroup={groupJump}
        jumpToChunk={jump}
      />
    </ReviewSessionProvider>
  );
  const { rerender } = render(renderReader(inventory));
  expect(screen.queryByText(/Touches auth/)).toBeNull();
  const flag = screen.getByRole("button", { name: /No tests.*Dismissed/ });
  fireEvent.click(flag);
  expect(jump).toHaveBeenCalledWith("old", expect.anything());
  searchFor("placeholder");
  expect(screen.getByText("Additional changes")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: /Edit hint.*Shorten the placeholder/ }),
  );
  expect(groupJump).toHaveBeenCalledWith("copy", expect.anything());

  searchFor("legacy.ts");
  expect(screen.getByText("Renamed from legacy.ts")).toBeTruthy();
  const ordinary = deriveInventory(appI18n.t, model);
  rerender(renderReader(ordinary));
  expect(screen.getByRole("status").textContent).toBe("0 results");
  expect(screen.queryByText(/Dismissed/)).toBeNull();
  searchFor("Edit hint");
  expect(screen.getByRole("button", { name: "Edit hint" })).toBeTruthy();
  expect(screen.queryByText("Additional changes")).toBeNull();
});

it("keeps the remainder separate from folds and Additional changes", () => {
  const brief = {
    ...briefFixture,
    unattributed: [
      {
        file: "src/other.ts",
        addedRanges: [{ start: 1, end: 1 }],
        removedRanges: [{ start: 2, end: 3 }],
      },
    ],
  };
  const model = buildBriefViewModel(brief);
  const totals = summarizeProgress(model, new Set(), {});
  const jump = vi.fn();
  function showOverview(combined: boolean) {
    const result = combined ? current : undefined;
    const inventory = deriveInventory(appI18n.t, model, undefined, result);
    return (
      <Masthead
        hasToolbar
        combined={combined}
        inventoryLinks={
          <InventoryLinks groups={inventory.overview} jumpToGroup={jump} />
        }
        brief={brief}
        model={model}
        totals={totals}
        ownDraft={false}
      >
        {null}
      </Masthead>
    );
  }
  const { rerender } = render(showOverview(false));
  const title = "Unattributed remainder";
  expect(screen.queryByText(title)).toBeNull();
  const stats = within(screen.getByTestId("stats-card"));
  expect(stats.getByText("Unattributed")).toBeTruthy();

  rerender(showOverview(true));
  const folds = within(screen.getByTestId("masthead-folds"));
  expect(folds.queryByText(title)).toBeNull();
  const additional = screen.getByRole("button", { name: "Additional changes" });
  expect(additional.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: title }));
  expect(jump).toHaveBeenCalledWith(
    "unattributed-remainder",
    expect.anything(),
  );
});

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

it("drops a description link when the gallery loses access", () => {
  const key = "https://github.com/user-attachments/assets/first" as MediaKey;
  const entry = {
    kind: MediaKinds.IMAGE,
    key,
    source: key,
    caption: "Before editing",
  };
  const brief = {
    ...briefFixture,
    summaryMedia: {
      shown: [{ key, position: SummaryMediaPositions.AFTER_LEDE }],
    },
  };
  const openMedia = vi.fn();
  const gallery = {
    entries: [entry],
    lightbox: { hasMedia: () => true, openMedia },
  };
  const { rerender } = render(
    <InventoryMedia gallery={gallery} brief={brief} />,
  );
  const link = screen.getByRole("button", { name: /Before editing/ });
  expect(screen.getByText(/PR description · Revision 1/)).toBeTruthy();
  fireEvent.click(link);
  expect(openMedia).toHaveBeenCalledWith(key, link);
  const revoked = {
    ...gallery,
    lightbox: { hasMedia: () => false, openMedia },
  };
  rerender(<InventoryMedia gallery={revoked} brief={brief} />);
  expect(screen.queryByText(/Before editing/)).toBeNull();
  rerender(<InventoryMedia gallery={gallery} brief={briefFixture} />);
  expect(screen.queryByRole("button")).toBeNull();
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

it("finds unchanged callers separately without searching GitHub per key", async () => {
  const scope = {
    repoId: "7",
    prNumber: 23,
    base: "a".repeat(40),
    head: "b".repeat(40),
    viewerId: "8",
  };
  const result = makeCombinedResult(scope, "2026-12-20T12:00:00.000Z");
  const use = { ref: scope.head, path: "src/Brief.tsx", from: 5, to: 5 };
  const before = { ...use, ref: scope.base, path: "src/time.ts", value: 30000 };
  const after = { ...before, ref: scope.head, value: 10000 };
  const relatedCode = {
    callers: [{ symbol: "POLL_MS", before, after, use }],
    gaps: [],
  };
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      Response.json({ ...result, resultId: result.id, relatedCode }),
    )
    .mockResolvedValueOnce(
      Response.json({ ...use, lines: ["run(POLL_MS);"], totalLines: 5 }),
    );
  vi.stubGlobal("fetch", fetch);
  try {
    const inventory: Inventory = {
      files: [],
      groups: [],
      overview: [],
      flagsByOutcome: new Map(),
      complete: true,
      related: { scope, result },
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CombinedInventory
          inventory={inventory}
          jumpToGroup={vi.fn()}
          jumpToChunk={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(fetch).not.toHaveBeenCalled();
    searchFor("brief.TSX");
    const caller = await screen.findByRole("button", {
      name: /src\/Brief.tsx/,
    });
    expect(screen.getByText("Related code")).toBeTruthy();
    expect(screen.getByText(/30000.*10000/)).toBeTruthy();
    expect(screen.queryByText(/changed file/)).toBeNull();
    fireEvent.click(caller);
    await screen.findByText("run(POLL_MS);");
    searchFor("different");
    expect(caller.isConnected).toBe(false);
    searchFor("poll_ms");
    expect(
      screen
        .getByRole("button", { name: /src\/Brief.tsx/ })
        .getAttribute("aria-expanded"),
    ).toBe("false");
    searchFor("");
    expect(screen.queryByText("Related code")).toBeNull();
    searchFor("poll_ms");
    expect(screen.getByRole("button", { name: /src\/Brief.tsx/ })).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
  }
});
