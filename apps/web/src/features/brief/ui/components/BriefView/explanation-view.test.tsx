// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Specificities, type IntentCheck } from "brief-core/types";
import type { ExplanationResult } from "contract";
import { afterEach, expect, it, vi } from "vitest";

import { buildExplanationQueryOptions } from "../../../explanation/queries";
import type { ExplanationScope } from "../../../explanation/types";
import { createFileRowsCache } from "../../../model/file-rows/cache";
import type { Brief } from "../../../model/types";
import {
  briefFixture,
  makeExplanationResult,
} from "../../../test-utils/fixtures";
import {
  mountBriefView,
  type BriefViewOverrides,
} from "../../../test-utils/render";

const NOW = "2026-12-20T12:00:00.000Z";
const SCOPE: ExplanationScope = {
  repoId: "7",
  prNumber: 23,
  viewerId: "8",
  base: "a".repeat(40),
  head: "b".repeat(40),
};

const intentCheck: IntentCheck = {
  ticketUrls: [],
  ticketTitles: [],
  specificity: Specificities.PRECISE,
  scopeNote: "",
  accomplished: [
    {
      intent: "Poll sooner",
      quote: "",
      sourceUrl: "",
      groupIds: [],
      acknowledged: false,
    },
  ],
  statedButMissing: [],
  doneButUnstated: [],
  deviations: [],
  maskedFixes: [],
};

afterEach(() => {
  vi.restoreAllMocks();
});

/** Mounts the Brief with its own explanation, current for this revision. */
async function mountExplained(
  brief: Brief,
  result: ExplanationResult,
  overrides: BriefViewOverrides = {},
) {
  Element.prototype.scrollIntoView = vi.fn();
  const queryClient = new QueryClient();
  const { queryKey } = buildExplanationQueryOptions(SCOPE);
  queryClient.setQueryData(queryKey, {
    state: "current",
    enabled: true,
    canRequest: false,
    result,
  });
  return mountBriefView(
    { brief, repoId: SCOPE.repoId, explanationScope: SCOPE, ...overrides },
    { queryClient },
  );
}

/** One outcome on the fixture's first file, whose lines have not loaded. */
function makeUnloaded() {
  const chunks = briefFixture.chunks.map(({ diff: _diff, ...chunk }) => chunk);
  const result = makeExplanationResult(SCOPE, NOW);
  const [outcome] = result.answer.outcomes;
  const first = {
    ...outcome!.first,
    path: "src/leak.ts",
    startLine: 11,
    endLine: 11,
  };
  const outcomes = [{ ...outcome!, first }];
  return {
    brief: { ...briefFixture, chunks },
    result: { ...result, answer: { ...result.answer, outcomes } },
  };
}

function findPanel(): HTMLElement {
  return screen.getByRole("region", { name: "High-level explanation" });
}

function followCodeLink(): HTMLElement {
  const link = within(findPanel()).getByRole("button", { name: "View code" });
  link.focus();
  fireEvent.click(link);
  return link;
}

it("opens the changed file while its lines are still loading", async () => {
  const navigateLink = vi.fn();
  const { brief, result } = makeUnloaded();
  await mountExplained(brief, result, { navigateLink });

  followCodeLink();
  await waitFor(() =>
    expect(document.activeElement?.closest("#chunk-a")).toBeTruthy(),
  );
  expect(within(findPanel()).queryByText(/could not be matched/)).toBeNull();
  // A history entry of its own, so Back returns to the explanation.
  expect(navigateLink).toHaveBeenCalledWith("chunk-a", { replace: false });
});

const RENAME_PATCH = `diff --git a/src/old-leak.ts b/src/leak.ts
similarity index 60%
rename from src/old-leak.ts
rename to src/leak.ts
--- a/src/old-leak.ts
+++ b/src/leak.ts
@@ -10,2 +10,2 @@
 kept
-old
+new
`;

it.each([
  [
    "opens a renamed file's old lines",
    RENAME_PATCH,
    { opened: true, missed: false },
  ],
  ["says it found no old lines", "", { opened: false, missed: true }],
])("%s once the diff has loaded", async (_case, patch, end) => {
  const { brief, result } = makeUnloaded();
  const [outcome] = result.answer.outcomes;
  const first = {
    ...outcome!.first,
    path: "src/old-leak.ts",
    side: "old" as const,
    ref: result.mergeBaseSha,
    lines: ["old"],
  };
  const outcomes = [{ ...outcome!, first }];
  const answer = { ...result.answer, outcomes };
  const [changed, ...others] = brief.chunks;
  const chunk = { ...changed!, removedRanges: [{ start: 11, end: 11 }] };
  const view = await mountExplained(
    { ...brief, chunks: [chunk, ...others] },
    { ...result, answer },
  );

  const link = followCodeLink();
  const missing = /could not be matched/;
  expect(within(findPanel()).queryByText(missing)).toBeNull();
  expect(document.activeElement).toBe(link);

  const filePatches = new Map([["src/leak.ts", patch]]);
  view.rerender({ filePatches, fileRows: createFileRowsCache(filePatches) });
  await waitFor(() =>
    expect({
      opened: !!document.activeElement?.closest("#chunk-a"),
      missed: !!within(findPanel()).queryByText(missing),
    }).toEqual(end),
  );
});

it("leaves Focus when the reader goes back to the explanation", async () => {
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue(
    Object.assign([new DOMRect()], { item: () => null }),
  );
  const { brief, result } = makeUnloaded();
  await mountExplained(brief, result);
  const link = followCodeLink();
  await waitFor(() =>
    expect(document.activeElement?.closest("#chunk-a")).toBeTruthy(),
  );
  fireEvent.keyDown(window, { key: "z" });
  expect(await screen.findByTestId("focus-indicator")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: /^Back to explanation/ }));

  expect(screen.queryByTestId("focus-indicator")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(link));
});

it("opens the intent check from the explanation's goals", async () => {
  await mountExplained(
    { ...briefFixture, intentCheck },
    makeExplanationResult(SCOPE, NOW),
  );

  const panel = screen.getByRole("region", { name: "High-level explanation" });
  expect(within(panel).getByText(/1 stated goal is met/)).toBeTruthy();
  const toggle = screen.getByRole("button", { name: /^intent check/i });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  const link = within(panel).getByRole("button", { name: "See Intent check" });
  fireEvent.click(link, { detail: 0 });

  await waitFor(() =>
    expect(toggle.getAttribute("aria-expanded")).toBe("true"),
  );
  await waitFor(() => expect(document.activeElement).toBe(toggle));
});
