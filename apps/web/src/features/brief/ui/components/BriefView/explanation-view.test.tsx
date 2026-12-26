// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Specificities, type IntentCheck } from "brief-core/types";
import { expect, it, vi } from "vitest";

import { buildCombinedQueryOptions } from "../../../combined/queries";
import type { CombinedScope } from "../../../combined/types";
import { briefFixture, makeCombinedResult } from "../../../test-utils/fixtures";
import { mountBriefView } from "../../../test-utils/render";

const NOW = "2026-12-20T12:00:00.000Z";
const SCOPE: CombinedScope = {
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

it("opens the intent check from the explanation's goals", async () => {
  Element.prototype.scrollIntoView = vi.fn();
  const queryClient = new QueryClient();
  const { queryKey } = buildCombinedQueryOptions(SCOPE);
  queryClient.setQueryData(queryKey, {
    state: "current",
    enabled: true,
    canRequest: false,
    result: makeCombinedResult(SCOPE, NOW),
  });
  await mountBriefView(
    {
      brief: { ...briefFixture, intentCheck },
      repoId: SCOPE.repoId,
      combinedScope: SCOPE,
    },
    { queryClient },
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
