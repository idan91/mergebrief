// @vitest-environment jsdom
import type { StoredRevisionNarrative } from "brief-core/artifact";
import type { RevisionNarrative } from "brief-core/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { ApiError, ApiErrorCodes } from "@web/data/apiFetch";

import type { ComparisonQuery } from "../../../../model/comparison/comparison-query";
import type { BriefComparisonPlan } from "../../../../model/comparison/types";
import type { Brief, ComparisonMarks } from "../../../../model/types";
import { DeltaSpanStatuses } from "../types";
import { useRevisionTiming } from "./useRevisionTiming";
import { useComparisonOverlay } from "./useComparisonOverlay";

const PR = {
  repo: "acme/widgets",
  number: 7,
  title: "t",
  url: "https://example.com/pr/7",
  sha: "head1234",
  description: "",
};

const BRIEF: Brief = {
  artifactKind: "brief",
  pr: PR,
  summary: "s",
  changeGroups: [],
  chunks: [],
  concernView: [],
};

const DELTA: Brief = {
  artifactKind: "delta",
  pr: PR,
  summary: "Delta since your checkpoint.",
  baselineSha: "chk1234",
  headSha: "head1234",
  changeGroups: [
    {
      id: "dg1",
      title: "Guarded shared path",
      summary: "g",
      dominantCategory: "bugfix",
      secondaryCategories: [],
      uncertain: false,
      uncertainBetween: [],
    },
  ],
  chunks: [
    {
      id: "dchunk-a",
      changeGroupId: "dg1",
      file: "src/a.ts",
      concern: "implementation",
      role: "core",
      loc: { added: 1, deleted: 1 },
      addedRanges: [{ start: 2, end: 2 }],
      removedRanges: [{ start: 2, end: 2 }],
      riskSurface: [],
    },
  ],
  concernView: [],
};

const MARKS: ComparisonMarks = {
  baselineSha: "chk1234",
  headSha: "head1234",
  baselineLabel: "checkpoint",
  baselineIndex: 1,
  files: [],
};

const SPAN_DIFF = [
  "diff --git a/src/a.ts b/src/a.ts",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -1,3 +1,3 @@",
  " const a = 1;",
  "-console.log(a);",
  "+validate(a);",
  " export { a };",
].join("\n");

const NARRATIVE: RevisionNarrative = {
  artifactKind: "revisionNarrative",
  pr: PR,
  prevHeadSha: "prev1234",
  headSha: "head1234",
  prevIndex: 1,
  headIndex: 2,
  generation: { provider: "anthropic", model: "m", effort: null },
  overview: "Replaces the log with a validation.",
  chunks: [
    {
      id: "rc1",
      briefChangeGroupId: "g1",
      file: "src/a.ts",
      addedRanges: [{ start: 2, end: 2 }],
      removedRanges: [{ start: 2, end: 2 }],
      summary: "Validates instead of logging.",
    },
  ],
};

const ADDED_ONLY_NARRATIVE: RevisionNarrative = {
  ...NARRATIVE,
  chunks: [{ ...NARRATIVE.chunks[0]!, removedRanges: [] }],
};

function stubQuery<T>(
  key: string,
  value: () => Promise<T>,
): ComparisonQuery<T> {
  return { queryKey: [key], queryFn: value, retry: false };
}

function stubPlan(
  spanFn: () => Promise<string>,
  spanEnabled = true,
): BriefComparisonPlan {
  return {
    lastReview: {
      marks: stubQuery("marks", () => Promise.resolve(MARKS)),
      delta: stubQuery("delta", () => Promise.resolve(DELTA)),
      rawDiff: { ...stubQuery("span", spanFn), enabled: spanEnabled },
    },
    previousBrief: {
      marks: stubQuery("prev-marks", () => Promise.resolve(MARKS)),
      rawDiff: stubQuery("prev-span", spanFn),
    },
  };
}

function stubNarrativePlan(
  spanFn: () => Promise<string>,
  narrative: RevisionNarrative,
  spanEnabled = true,
): BriefComparisonPlan {
  return {
    previousBrief: {
      marks: stubQuery("prev-marks", () => Promise.resolve(MARKS)),
      narrative: stubQuery<StoredRevisionNarrative>("narrative", () =>
        Promise.resolve(narrative),
      ),
      rawDiff: { ...stubQuery("prev-span", spanFn), enabled: spanEnabled },
    },
    lastReview: {
      marks: stubQuery("marks", () => Promise.resolve(MARKS)),
    },
  };
}

function renderOverlay(
  plan: BriefComparisonPlan,
  compare: "last-review" | "previous-brief",
  view: "changes" | "full" = "changes",
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const rendered = renderHook(
    () =>
      useComparisonOverlay({
        brief: BRIEF,
        comparisonPlan: plan,
        searchParams: { view, compare },
      }),
    { wrapper },
  );

  return { ...rendered, client };
}

describe("useComparisonOverlay delta rows on the database path", () => {
  it("fetches the span diff once the delta lands and attaches its rows", async () => {
    const spanFn = vi.fn(async () => SPAN_DIFF);
    const { result } = renderOverlay(stubPlan(spanFn), "last-review");

    await waitFor(() =>
      expect(result.current.deltaSpanStatus).toBe(DeltaSpanStatuses.READY),
    );
    expect(spanFn).toHaveBeenCalledTimes(1);
    const rows = result.current.delta?.chunks[0]?.diff ?? [];
    expect(rows.map((row) => row.kind)).toEqual([
      "hunk",
      "ctx",
      "del",
      "add",
      "ctx",
    ]);
    expect(rows.every((row) => row.origin === "guest")).toBe(true);
  });

  it("shows the delta before its rows: loading until the span lands", async () => {
    let releaseSpan: (() => void) | undefined;
    const spanFn = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          releaseSpan = () => resolve(SPAN_DIFF);
        }),
    );
    const { result } = renderOverlay(stubPlan(spanFn), "last-review");

    await waitFor(() => expect(result.current.delta).not.toBeNull());
    expect(result.current.deltaSpanStatus).toBe(DeltaSpanStatuses.LOADING);
    expect(result.current.delta?.chunks[0]?.diff).toBeUndefined();

    releaseSpan?.();
    await waitFor(() =>
      expect(result.current.deltaSpanStatus).toBe(DeltaSpanStatuses.READY),
    );
  });

  it("keeps the delta and reports an error when the span diff fails", async () => {
    const spanFn = vi.fn(() => Promise.reject(new Error("proxy down")));
    const { result } = renderOverlay(stubPlan(spanFn), "last-review");

    await waitFor(() =>
      expect(result.current.deltaSpanStatus).toBe(DeltaSpanStatuses.ERROR),
    );
    expect(result.current.delta?.chunks[0]?.diff).toBeUndefined();
    expect(result.current.deltaSpanLanding.retry).toBeUndefined();
  });

  it("reports a timed-out span read and refetches it on retry", async () => {
    const spanFn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(
        new ApiError(ApiErrorCodes.DIFF_FETCH_TIMEOUT, 504, "/diff"),
      )
      .mockResolvedValueOnce(SPAN_DIFF);
    const { result } = renderOverlay(stubPlan(spanFn), "last-review");

    await waitFor(() =>
      expect(result.current.deltaSpanStatus).toBe(DeltaSpanStatuses.TIMED_OUT),
    );
    result.current.deltaSpanLanding.retry?.retry();

    await waitFor(() =>
      expect(result.current.deltaSpanStatus).toBe(DeltaSpanStatuses.READY),
    );
    expect(result.current.deltaSpanLanding.retry).toBeUndefined();
  });

  it("keeps rows that landed through a failed refetch", async () => {
    const spanFn = vi
      .fn<() => Promise<string>>()
      .mockResolvedValueOnce(SPAN_DIFF)
      .mockRejectedValueOnce(new Error("proxy down"));
    const { result, client } = renderOverlay(stubPlan(spanFn), "last-review");
    await waitFor(() =>
      expect(result.current.deltaSpanStatus).toBe(DeltaSpanStatuses.READY),
    );

    await client.refetchQueries({ queryKey: ["span"] });

    await waitFor(() => expect(spanFn).toHaveBeenCalledTimes(2));
    expect(result.current.deltaSpanStatus).toBe(DeltaSpanStatuses.READY);
    expect(result.current.delta?.chunks[0]?.diff).toBeDefined();
  });

  it("never fetches the span before the delta it slices has landed", async () => {
    const spanFn = vi.fn(async () => SPAN_DIFF);
    const marksOnly: BriefComparisonPlan = {
      ...stubPlan(spanFn),
      lastReview: {
        marks: stubQuery("marks", () => Promise.resolve(MARKS)),
        rawDiff: stubQuery("span", spanFn),
      },
    };
    const { result } = renderOverlay(marksOnly, "last-review");

    await waitFor(() => expect(result.current.marks).not.toBeNull());
    expect(spanFn).not.toHaveBeenCalled();
    expect(result.current.deltaSpanStatus).toBe(DeltaSpanStatuses.ABSENT);
  });

  it("keeps the size limit with the last review markers", async () => {
    const plan: BriefComparisonPlan = {
      lastReview: {
        marks: stubQuery("marks", () => Promise.resolve(MARKS)),
        deltaSkipped: true,
      },
    };
    const { result } = renderOverlay(plan, "last-review", "full");
    await waitFor(() => expect(result.current.comparison.available).toBe(true));
    expect(result.current.comparison.source).toEqual({
      kind: "last-review",
      delta: null,
      deltaSkipped: true,
    });
  });

  it("never fetches the span in Full scope, which shows no delta rows", async () => {
    const spanFn = vi.fn(async () => SPAN_DIFF);
    const { result } = renderOverlay(stubPlan(spanFn), "last-review", "full");

    await waitFor(() => expect(result.current.delta).not.toBeNull());
    expect(spanFn).not.toHaveBeenCalled();
    expect(result.current.deltaSpanStatus).toBe(DeltaSpanStatuses.ABSENT);
  });

  it("leaves a span descriptor that disabled itself unfetched", async () => {
    const spanFn = vi.fn(async () => SPAN_DIFF);
    const { result } = renderOverlay(stubPlan(spanFn, false), "last-review");

    await waitFor(() => expect(result.current.delta).not.toBeNull());
    expect(spanFn).not.toHaveBeenCalled();
    expect(result.current.deltaSpanStatus).toBe(DeltaSpanStatuses.ABSENT);
  });

  it("never fetches the span under the Previous brief comparison", async () => {
    const spanFn = vi.fn(async () => SPAN_DIFF);
    const { result } = renderOverlay(stubPlan(spanFn), "previous-brief");

    await waitFor(() => expect(result.current.marks).not.toBeNull());
    expect(spanFn).not.toHaveBeenCalled();
    expect(result.current.deltaSpanStatus).toBe(DeltaSpanStatuses.ABSENT);
  });
});

describe("useComparisonOverlay narrative removed lines", () => {
  it("fetches the span once a narrative with removed lines shows in Changes", async () => {
    const spanFn = vi.fn(async () => SPAN_DIFF);
    const { result } = renderOverlay(
      stubNarrativePlan(spanFn, NARRATIVE),
      "previous-brief",
    );

    await waitFor(() =>
      expect(result.current.narrativeSpanRows).not.toBeUndefined(),
    );
    expect(spanFn).toHaveBeenCalledTimes(1);
    const rows = result.current.narrativeSpanRows?.getFileRows("src/a.ts");
    expect(rows?.some((row) => row.kind === "del")).toBe(true);
  });

  it("leaves the span alone when the narrative removed nothing", async () => {
    const spanFn = vi.fn(async () => SPAN_DIFF);
    const { result } = renderOverlay(
      stubNarrativePlan(spanFn, ADDED_ONLY_NARRATIVE),
      "previous-brief",
    );

    await waitFor(() => expect(result.current.narrative).not.toBeNull());
    expect(spanFn).not.toHaveBeenCalled();
    expect(result.current.narrativeSpanRows).toBeUndefined();
  });

  it("leaves the span alone in Full scope, which shows no narrative cards", async () => {
    const spanFn = vi.fn(async () => SPAN_DIFF);
    const { result } = renderOverlay(
      stubNarrativePlan(spanFn, NARRATIVE),
      "previous-brief",
      "full",
    );

    await waitFor(() => expect(result.current.narrative).not.toBeNull());
    expect(spanFn).not.toHaveBeenCalled();
  });
});

describe("useComparisonOverlay narrative span gate", () => {
  it("leaves a span descriptor that disabled itself unfetched", async () => {
    const spanFn = vi.fn(async () => SPAN_DIFF);
    const { result } = renderOverlay(
      stubNarrativePlan(spanFn, NARRATIVE, false),
      "previous-brief",
    );

    await waitFor(() => expect(result.current.narrative).not.toBeNull());
    expect(spanFn).not.toHaveBeenCalled();
    expect(result.current.narrativeSpanRows).toBeUndefined();
  });

  it("never fetches the previous-brief span under the last-review comparison", async () => {
    const spanFn = vi.fn(async () => SPAN_DIFF);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    // A narrative read under Previous brief stays cached after a comparison switch.
    client.setQueryData(["narrative"], NARRATIVE);
    const { result } = renderOverlay(
      stubNarrativePlan(spanFn, NARRATIVE),
      "last-review",
      "changes",
      client,
    );

    await waitFor(() => expect(result.current.marks).not.toBeNull());
    expect(result.current.narrative).not.toBeNull();
    expect(spanFn).not.toHaveBeenCalled();
  });
});

it("keeps a certified unchanged span closed before the stub loads", () => {
  const { result } = renderOverlay(
    {
      previousBrief: {
        marks: stubQuery("marks", async () => MARKS),
        unchanged: true,
      },
    },
    "previous-brief",
  );
  expect(result.current.narrativeUnchanged).toBe(true);
});

it.each([false, true])(
  "measures surviving revision text with a blank lead %#",
  async (partial) => {
    const mark = vi.spyOn(performance, "mark");
    try {
      const effects = partial
        ? [
            {
              text: "A second effect.",
              support: [{ side: "new" as const, line: 1, chunkId: "c1" }],
            },
          ]
        : [];
      const { result } = renderOverlay(
        stubNarrativePlan(async () => "", {
          ...NARRATIVE,
          overview: "  ",
          effects,
        }),
        "previous-brief",
      );
      await waitFor(() => expect(result.current.narrative).not.toBeNull());
      renderHook(() =>
        useRevisionTiming(result.current, "current", "current-result"),
      );
      expect(mark).toHaveBeenCalledWith("comparison.answer", {
        detail: expect.objectContaining({
          permittedResultId: "current-result",
        }),
      });
      expect(mark).toHaveBeenCalledWith("comparison.ready", {
        detail: expect.objectContaining({ prose: partial }),
      });
    } finally {
      mark.mockRestore();
    }
  },
);

it("times late prose without restarting the selected span", async () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const mark = vi.spyOn(performance, "mark");
  try {
    const { rerender, result } = renderHook(
      (plan: BriefComparisonPlan) => {
        const overlay = useComparisonOverlay({
          brief: BRIEF,
          comparisonPlan: plan,
          searchParams: { view: "changes", compare: "previous-brief" },
        });
        useRevisionTiming(overlay, "off");
        return overlay;
      },
      { wrapper, initialProps: stubPlan(async () => "") },
    );
    await waitFor(() => expect(result.current.marks).not.toBeNull());
    rerender(stubNarrativePlan(async () => "", NARRATIVE));
    await waitFor(() => expect(result.current.narrative).not.toBeNull());
    expect(mark.mock.calls.map(([name]) => name)).toEqual([
      "comparison.view",
      "comparison.ready",
      "comparison.prose",
    ]);
  } finally {
    mark.mockRestore();
  }
});

it.each(["previous-brief", "last-review"] as const)(
  "reports a failed %s read without losing comparison marks",
  async (compare) => {
    const fail = async (): Promise<never> => {
      throw new Error("Unavailable");
    };
    const plan: BriefComparisonPlan = {
      previousBrief: {
        marks: stubQuery("marks", async () => MARKS),
        narrative: stubQuery<StoredRevisionNarrative>("narrative", fail),
      },
      lastReview: {
        marks: stubQuery("review", async () => MARKS),
        delta: stubQuery<Brief>("delta", fail),
      },
    };
    const { result } = renderOverlay(plan, compare);
    await waitFor(() =>
      expect(result.current.revisionFailure).toBe(
        "brief.changes.revisionReadFailed",
      ),
    );
    expect(result.current.marks).toEqual(MARKS);
  },
);

it("distinguishes a missing revision after a replacement", async () => {
  const plan: BriefComparisonPlan = {
    lastReview: {
      marks: stubQuery("marks", async () => MARKS),
      delta: stubQuery<Brief>("delta", async () => {
        throw new ApiError(ApiErrorCodes.NOT_FOUND, 404, "/delta");
      }),
    },
  };
  const { result } = renderOverlay(plan, "last-review");
  await waitFor(() =>
    expect(result.current.revisionFailure).toBe(
      "brief.changes.revisionReadMissing",
    ),
  );
});

it("withholds stale or failed marks after switching comparisons", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const span = {
    base: "base",
    previousBase: "prior",
    head: "head1234",
    headIndex: 2,
  };
  const evidence = {
    effects: [{ support: [{ side: "new" as const, chunkId: "rc1", line: 2 }] }],
    highlights: {
      digest: "a".repeat(64),
      ranges: [
        {
          point: "p0",
          field: "explanation" as const,
          scope: "inline" as const,
          start: 0,
          end: 3,
          effect: 1,
        },
      ],
    },
  };
  const previousBrief = {
    highlightSpan: {
      ...span,
      comparison: "previous" as const,
      baseline: NARRATIVE.prevHeadSha,
    },
    marks: stubQuery("previous", async () => ({
      ...MARKS,
      baselineSha: NARRATIVE.prevHeadSha,
    })),
    narrative: stubQuery<StoredRevisionNarrative>("narrative", async () => ({
      ...NARRATIVE,
      ...evidence,
    })),
  };
  const lastReview = {
    highlightSpan: {
      ...span,
      comparison: "review" as const,
      baseline: MARKS.baselineSha,
    },

    delta: stubQuery<Brief>("delta", async () => ({
      ...DELTA,
      ...evidence,
      headIndex: 2,
    })),
  };
  const { result, rerender } = renderHook(
    (mode: string) => {
      const compare = mode === "previous" ? "previous-brief" : "last-review";
      const marks = stubQuery("review-" + mode, async () => {
        if (mode === "failed") {
          throw new Error("failed marks");
        }
        return mode === "wrong" ? { ...MARKS, baselineSha: "other" } : MARKS;
      });
      return useComparisonOverlay({
        brief: BRIEF,
        comparisonPlan: { previousBrief, lastReview: { ...lastReview, marks } },
        searchParams: { view: "full", compare },
      });
    },
    { wrapper, initialProps: "previous" },
  );
  await waitFor(() =>
    expect(result.current.highlights?.span).toEqual(
      previousBrief.highlightSpan,
    ),
  );
  rerender("checkpoint");
  await waitFor(() =>
    expect(result.current.highlights?.span).toEqual(lastReview.highlightSpan),
  );
  rerender("wrong");
  await waitFor(() => expect(result.current.marks?.baselineSha).toBe("other"));
  expect(result.current.highlights).toBeUndefined();
  rerender("failed");
  await waitFor(() =>
    expect(client.getQueryState(["review-failed"])?.status).toBe("error"),
  );
  expect(result.current.highlights).toBeUndefined();
});
