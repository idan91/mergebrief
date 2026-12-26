// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { BottomSheet } from "@web/components/BottomSheet";
import {
  ChangeGroupCategories,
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
import { briefFixture, makeChunk } from "../../../test-utils/fixtures";
import {
  buildBriefViewModel,
  type BriefViewModel,
} from "../../../model/utils/view-model";
import { GroupRow } from "../BriefView/Sidebar/Tabs/ThisPr/GroupRow";
import { CombinedInventory } from ".";
import { OutcomeWarnings } from "./OutcomeWarnings";
import { deriveInventory } from "./utils";

function searchFor(value: string) {
  const search = screen.getByRole("searchbox", { name: "Search this PR" });
  search.focus();
  fireEvent.change(search, { target: { value } });
  return search;
}

function renderSearch(
  model: BriefViewModel,
  patch?: string,
  session = emptySessionPayload(),
) {
  const patches =
    patch === undefined ? undefined : splitUnifiedDiffByFile(patch);
  const jump = vi.fn();
  render(
    <ReviewSessionProvider briefId="test" model={model} session={session}>
      <CombinedInventory
        inventory={deriveInventory(appI18n.t, model, patches)}
        jumpToChunk={jump}
        renderGroups={(groups, match) =>
          groups.map((group) => (
            <GroupRow
              key={group.id}
              activeGroupId={null}
              group={group}
              jumpToGroup={vi.fn()}
              match={match}
            />
          ))
        }
      >
        <p>Every change group</p>
      </CombinedInventory>
    </ReviewSessionProvider>,
  );
  return jump;
}

function getSection(name: RegExp) {
  return screen.getByRole("button", { name });
}

it("searches the last of 170 files and goes to its first change", () => {
  const paths = [
    "src/leak.ts",
    ...Array.from({ length: 168 }, (_, index) => `icons/${index}.png`),
    "i18n/test/catalog.test.ts",
  ];
  const diff = paths.map((path) => `diff --git a/${path} b/${path}`).join("\n");
  const last = {
    ...makeChunk(),
    id: "last",
    file: "i18n/test/catalog.test.ts",
    addedRanges: [{ start: 42, end: 44 }],
  };
  const chunks = [...briefFixture.chunks, last];
  const jump = renderSearch(
    buildBriefViewModel({ ...briefFixture, chunks }),
    diff,
  );
  expect(screen.getByText("Every change group")).toBeTruthy();
  expect(screen.queryByText("catalog.test.ts")).toBeNull();

  const search = searchFor("CATALOG.test");
  expect(screen.queryByText("Every change group")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe("1 result");
  const row = screen.getByRole("listitem");
  expect(row.textContent).toContain("+3");
  expect(row.querySelector("mark")?.textContent).toBe("catalog.test");
  expect(document.activeElement).toBe(search);
  fireEvent.click(screen.getByRole("button", { name: "catalog.test.ts" }));
  expect(jump).toHaveBeenCalledWith("last", expect.anything());

  fireEvent.keyDown(search, { key: "Escape" });
  expect(screen.getByText("Every change group")).toBeTruthy();
});

it("shows found change groups as This PR does and folds them away", () => {
  const changeGroups = [
    briefFixture.changeGroups[0]!,
    {
      ...briefFixture.changeGroups[0]!,
      id: "copy",
      title: "Edit the leak hint",
    },
  ];
  const chunks = [
    ...briefFixture.chunks,
    { ...makeChunk(), id: "hint", file: "src/hint.ts", changeGroupId: "copy" },
  ];
  renderSearch(buildBriefViewModel({ ...briefFixture, changeGroups, chunks }));
  searchFor("hint");
  const row = getSection(/Edit the leak hint.*Bug fix.*0 of 1 viewed/);
  expect(row.querySelector("mark")?.textContent).toBe("hint");
  expect(screen.getByText("hint", { selector: "li mark" })).toBeTruthy();

  const heading = getSection(/^Change groups 1$/);
  fireEvent.click(heading);
  expect(heading.getAttribute("aria-expanded")).toBe("false");
  expect(row.isConnected).toBe(false);
  expect(getSection(/^Files 1$/).getAttribute("aria-expanded")).toBe("true");

  searchFor("bug fix");
  expect(getSection(/^Change groups 2$/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Files/ })).toBeNull();
});

it("finds a group by the kind of change its reviewer set", () => {
  const session = {
    ...emptySessionPayload(),
    reclassifications: [
      {
        changeGroupId: briefFixture.changeGroups[0]!.id,
        category: ChangeGroupCategories.LIB_BUMP,
      },
    ],
  };
  renderSearch(buildBriefViewModel(briefFixture), undefined, session);
  searchFor("library");
  expect(getSection(/Library bump/)).toBeTruthy();
  searchFor("bug fix");
  expect(screen.queryByRole("button", { name: /^Change groups/ })).toBeNull();
});

it("lists files named for a search ahead of files stored under it", () => {
  const paths = ["search/index.ts", "src/search.ts", "docs/other.md"];
  const diff = paths.map((path) => `diff --git a/${path} b/${path}`).join("\n");
  renderSearch(buildBriefViewModel(briefFixture), diff);
  searchFor("search");
  const rows = screen.getAllByRole("listitem");
  expect(rows.map((row) => row.textContent)).toEqual([
    "search.tssrcFile changed without content changes.",
    "index.tssearchFile changed without content changes.",
  ]);
});

it("links each change group of a renamed file to its change there", () => {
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
  const jump = renderSearch(
    buildBriefViewModel({ ...briefFixture, changeGroups, chunks }),
    "diff --git a/old.ts b/src/a.ts\nrename from old.ts\nrename to src/a.ts",
  );
  searchFor("old.ts");
  const row = screen.getByRole("listitem");
  expect(row.textContent).toContain("Renamed from old.ts");
  // Eight groups hold the same three lines, which count once.
  expect(row.textContent).toContain("+3");
  const links = screen.getAllByRole("button", { name: /^Change group \d/ });
  expect(links).toHaveLength(8);
  fireEvent.click(getSection(/^Change group 8: Consumer 8$/));
  expect(jump).toHaveBeenCalledWith("chunk-7", expect.anything());
});

it("draws the first 100 files and says there are more", () => {
  const paths = Array.from({ length: 170 }, (_, index) => `icons/${index}.png`);
  const diff = paths.map((path) => `diff --git a/${path} b/${path}`).join("\n");
  renderSearch(buildBriefViewModel(briefFixture), diff);
  const more = /^Showing the first 100 files/;
  searchFor("icons");
  expect(getSection(/^Files 170$/)).toBeTruthy();
  expect(screen.getAllByRole("listitem")).toHaveLength(100);
  expect(screen.getByText(more)).toBeTruthy();
  searchFor("icons/16");
  expect(screen.getAllByRole("listitem")).toHaveLength(11);
  expect(screen.queryByText(more)).toBeNull();
});

it("says when nothing matches", () => {
  renderSearch(buildBriefViewModel(briefFixture), "");
  searchFor("  zzz ");
  expect(screen.getByText("Nothing matches “zzz”")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("0 results");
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
    headline: "Changed input",
    summary: "",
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

it("matches an outcome's old lines to the flags on a renamed file", () => {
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
      addedRanges: [{ start: 20, end: 21 }],
      riskSurface: ["touches-auth"],
    },
  ];
  const model = buildBriefViewModel({ ...briefFixture, chunks });
  const patches = splitUnifiedDiffByFile(
    "diff --git a/legacy.ts b/src/a.ts\nrename from legacy.ts\nrename to src/a.ts\n@@ -20,2 +20,2 @@",
  );
  const inventory = deriveInventory(appI18n.t, model, patches, current);
  const flags = inventory.flagsByOutcome.get("input") ?? [];
  expect(flags.map((flag) => flag.chunkId)).toEqual(["old"]);
});

it("counts the open flags of an outcome and jumps to the first", () => {
  const chunks = [10, 20, 30].map((start) => ({
    ...makeChunk(),
    id: `line-${start}`,
    addedRanges: [{ start, end: start }],
    riskSurface: ["no-tests"],
  }));
  const model = buildBriefViewModel({ ...briefFixture, chunks });
  const [handled, ...open] = model.flags;
  expect.assert(handled);
  const inventory = {
    ...deriveInventory(appI18n.t, model),
    flagsByOutcome: new Map([
      ["input", [handled, ...open]],
      ["handled", [handled]],
    ]),
  };
  const session = {
    ...emptySessionPayload(),
    dispositions: [
      {
        filePath: handled.file,
        attribute: handled.attr,
        regionStart: 10,
        regionEnd: 10,
        decision: DispositionDecisions.DISMISSED,
        reason: "Covered",
      },
    ],
  };
  const jump = vi.fn();
  render(
    <ReviewSessionProvider briefId="test" model={model} session={session}>
      {["input", "handled"].map((id) => (
        <OutcomeWarnings
          key={id}
          inventory={inventory}
          outcomeId={id}
          jumpToChunk={jump}
        />
      ))}
    </ReviewSessionProvider>,
  );
  const link = screen.getByRole("button");
  expect(link.textContent).toBe("2 open flags");
  fireEvent.click(link);
  expect(jump).toHaveBeenCalledWith(open[0]?.chunkId, expect.anything());
});

it("keeps a flag-only file and an incomplete list searchable", () => {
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
  const jump = renderSearch(model);
  searchFor("readme");
  expect(screen.getByText(/file list is incomplete/)).toBeTruthy();
  const [row] = screen.getAllByRole("listitem");
  expect(row?.textContent).toMatch(/\+6 −1.*Unattributed remainder/);

  searchFor(".npmrc");
  fireEvent.click(getSection(/^\.npmrc$/));
  expect(jump).toHaveBeenLastCalledWith(
    model.groups.at(-1)?.chunks[0]?.id,
    expect.anything(),
  );
});

it("clears the search before Escape closes the sheet", () => {
  const close = vi.fn();
  const model = buildBriefViewModel(briefFixture);
  const patches = splitUnifiedDiffByFile(
    "diff --git a/icon.png b/next.png\ncopy from icon.png\ncopy to next.png\nBinary files a/icon.png and b/next.png differ",
  );
  render(
    <ReviewSessionProvider briefId="test" model={model}>
      <BottomSheet
        label="This PR"
        closeLabel="Close"
        close={close}
        initialFocusSelector='input[type="search"]'
      >
        <CombinedInventory
          inventory={deriveInventory(appI18n.t, model, patches)}
          jumpToChunk={vi.fn()}
          renderGroups={vi.fn()}
        >
          <p>Every change group</p>
        </CombinedInventory>
      </BottomSheet>
    </ReviewSessionProvider>,
  );
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  const search = searchFor("icon.png");
  const row = screen.getByRole("listitem");
  expect(row.textContent).toBe("next.pngCopied from icon.pngBinary file");
  expect(within(row).queryByRole("button")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(document.activeElement).toBe(search);

  searchFor("icon.png");
  fireEvent.keyDown(search, { key: "Escape" });
  expect(close).not.toHaveBeenCalled();
  fireEvent.keyDown(search, { key: "Escape" });
  expect(close).toHaveBeenCalledOnce();
});
