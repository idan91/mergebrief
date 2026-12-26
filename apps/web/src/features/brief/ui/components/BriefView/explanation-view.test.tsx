// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Specificities, type IntentCheck } from "brief-core/types";
import type { ExplanationResult } from "contract";
import { expect, it, vi } from "vitest";

import { buildExplanationQueryOptions } from "../../../explanation/queries";
import type { ExplanationScope } from "../../../explanation/types";
import type { Brief } from "../../../model/types";
import {
  briefFixture,
  makeExplanationResult,
} from "../../../test-utils/fixtures";
import { mountBriefView } from "../../../test-utils/render";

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

/** Mounts the Brief with its own explanation, current for this revision. */
async function mountExplained(brief: Brief, result: ExplanationResult) {
  Element.prototype.scrollIntoView = vi.fn();
  const queryClient = new QueryClient();
  const { queryKey } = buildExplanationQueryOptions(SCOPE);
  queryClient.setQueryData(queryKey, {
    state: "current",
    enabled: true,
    canRequest: false,
    result,
  });
  await mountBriefView(
    { brief, repoId: SCOPE.repoId, explanationScope: SCOPE },
    { queryClient },
  );
}

it("opens the changed file while its lines are still loading", async () => {
  const chunks = briefFixture.chunks.map(({ diff: _diff, ...chunk }) => chunk);
  const result = makeExplanationResult(SCOPE, NOW);
  const [outcome] = result.answer.outcomes;
  const first = { ...outcome!.first, path: "src/leak.ts", startLine: 11 };
  const outcomes = [{ ...outcome!, first: { ...first, endLine: 11 } }];
  await mountExplained(
    { ...briefFixture, chunks },
    { ...result, answer: { ...result.answer, outcomes } },
  );

  const panel = screen.getByRole("region", { name: "High-level explanation" });
  const link = within(panel).getByRole("button", { name: "View code" });
  link.focus();
  fireEvent.click(link);

  await waitFor(() =>
    expect(document.activeElement?.closest("#chunk-a")).toBeTruthy(),
  );
  expect(within(panel).queryByText(/could not be matched/)).toBeNull();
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
