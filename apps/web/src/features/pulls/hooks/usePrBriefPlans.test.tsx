// @vitest-environment jsdom
// The rendered-brief plan assembly: identity pinning (commit_id = the RENDERED
// span's head, never meta.headSha), own-draft affordance gating, and
// comparison-availability scoping.
import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

import { apiFetch } from "@web/data/apiFetch";
import { useFixtureComparisonOverlay } from "@web/features/brief/test-utils";
import type * as PostCommentModule from "../transport/postComment";

import {
  buildDbComparisonMarksQueryOptions,
  buildPrMetaQueryOptions,
} from "../queries";
import type { Span } from "../utils/briefRouteState";
import { resolveDbTimeline } from "../utils/dbTimeline";
import { makePrSummary } from "../test-utils";
import type { PrComparisons, PrSummary } from "../types";
import { usePrBriefPlans } from "./usePrBriefPlans";

vi.mock(import("@web/data/apiFetch"), async (importOriginal) => ({
  ...(await importOriginal()),
  apiFetch: vi.fn(),
}));
vi.mock("../transport/submitReview", () => ({
  submitReview: vi.fn(),
  previewReview: vi.fn(),
}));
vi.mock("../../conversation/resolve", () => ({
  setThreadResolution: vi.fn(async () => ({
    kind: "done",
    resolved: true,
    alreadyInTargetState: false,
  })),
}));
vi.mock("../transport/postComment", async (importOriginal) => ({
  ...(await importOriginal<typeof PostCommentModule>()),
  postInlineComment: vi.fn(),
}));

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      {children}
    </QueryClientProvider>
  );
}

/** A wrapper over a CALLER-OWNED client, so invalidations are observable. */
function wrapperWith(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

function meta(overrides: Partial<PrSummary> = {}): PrSummary {
  return makePrSummary({
    baseSha: "base-2",
    headSha: "head-2",
    briefAvailable: true,
    headBriefStored: true,
    ...overrides,
  });
}

/** A one-revision timeline at the current head, carrying these comparisons. */
function makeTimeline(
  comparisons: PrComparisons,
  baseSha = "base-2",
): ReturnType<typeof resolveDbTimeline> {
  const revision = {
    headSha: "head-2",
    baseSha,
    headIndex: 2,
    createdAt: "2026-07-06T12:00:00.000Z",
    generatedAt: "2026-07-06T12:00:00.000Z",
    comparisons,
  };
  return resolveDbTimeline([revision], {});
}

const currentSpan: Span = { base: "base-2", head: "head-2" };
const historicalSpan: Span = { base: "base-1", head: "head-1" };

function renderPlans(overrides: {
  span?: Span;
  meta?: PrSummary;
  timeline?: Parameters<typeof usePrBriefPlans>[0]["timeline"];
}) {
  return renderHook(
    () =>
      usePrBriefPlans({
        repoId: "424242",
        prNumber: 7,
        span: overrides.span ?? currentSpan,
        meta: overrides.meta ?? meta(),
        timeline: overrides.timeline,
        revisionJump: undefined,
      }),
    { wrapper },
  );
}

describe("usePrBriefPlans", () => {
  it("keys the session store like a local brief id", () => {
    const { result } = renderPlans({});
    expect(result.current.briefId).toBe("db:424242:7:base-2:head-2");
  });

  it("names the RENDERED span on the submit write, never meta's head", async () => {
    const { submitReview } = vi.mocked(
      await import("../transport/submitReview"),
    );
    const { result } = renderPlans({ span: historicalSpan });
    void result.current.submitAction({ previewId: "one" });
    expect(submitReview.mock.calls[0]?.[2]).toMatchObject({ head: "head-1" });
    expect(submitReview.mock.calls[0]?.[3]).toEqual({
      previewId: "one",
    });
  });

  it("posts a draft BY ID against the rendered span", async () => {
    const { postInlineComment } = vi.mocked(
      await import("../transport/postComment"),
    );
    const { result } = renderPlans({
      meta: meta({ draft: true, viewerIsAuthor: true }),
    });
    void result.current.ownDraft?.postComment?.("9001");
    expect(postInlineComment).toHaveBeenCalledWith(
      "424242",
      7,
      expect.objectContaining({ head: "head-2" }),
      { draftId: "9001" },
    );
  });

  describe("own-draft gating", () => {
    it("absent on any non-own-draft view", () => {
      const { result } = renderPlans({});
      expect(result.current.ownDraft).toBeUndefined();
    });

    it("carries the actions at the current head", () => {
      const { result } = renderPlans({
        meta: meta({ draft: true, viewerIsAuthor: true }),
      });
      expect(result.current.ownDraft?.markReady).toBeDefined();
      expect(result.current.ownDraft?.postComment).toBeDefined();
    });

    it("keeps the STATE but drops the actions off the current head", () => {
      const { result } = renderPlans({
        span: historicalSpan,
        meta: meta({ draft: true, viewerIsAuthor: true }),
      });
      expect(result.current.ownDraft).toEqual({});
    });
  });

  describe("comparison scoping", () => {
    const comparisons: PrSummary["comparisons"] = {
      previousBrief: {
        kind: "available",
        baselineSha: "head-1",
        baselineIndex: 1,
        narrativeAvailable: true,
      },
      lastReview: {
        kind: "available",
        baselineSha: "cp-1",
        deltaAvailable: false,
      },
    };

    it("withdraws only the rejected span while metadata is unavailable", async () => {
      const client = new QueryClient();
      const options = buildPrMetaQueryOptions("424242", 7);
      const selected: PrComparisons = {
        previousBrief: {
          kind: "available",
          baselineSha: "head-1",
          baselineIndex: 1,
          narrativeAvailable: true,
          spanSelection: "retired",
          selection: "prose",
        },
        lastReview: {
          kind: "available",
          baselineSha: "cp-1",
          deltaAvailable: true,
          spanSelection: "other",
        },
      };
      client.setQueryData(
        options.queryKey,
        meta({
          comparisons: selected,
          revisions: [
            {
              headSha: "head-2",
              baseSha: "base-2",
              headIndex: 2,
              createdAt: "2026-07-06T12:00:00.000Z",
              generatedAt: "2026-07-06T12:00:00.000Z",
              comparisons: selected,
            },
          ],
        }),
      );
      const refresh = vi.fn(async (): Promise<PrSummary> => {
        throw new Error("metadata unavailable");
      });
      const observer = new QueryObserver(client, {
        ...options,
        queryFn: refresh,
        retry: false,
        refetchOnMount: false,
      });
      const unsubscribe = observer.subscribe(() => {});
      vi.mocked(apiFetch).mockResolvedValueOnce(
        new Response("{}", { status: 404 }),
      );
      const marks = buildDbComparisonMarksQueryOptions(
        "424242",
        7,
        "head-1",
        "head-2",
        "previous-brief",
        1,
        "retired",
      );
      await expect(client.fetchQuery(marks)).rejects.toMatchObject({
        status: 404,
      });
      await waitFor(() =>
        expect(observer.getCurrentResult().isError).toBe(true),
      );
      const updated = client.getQueryData(options.queryKey);
      expect(updated?.comparisons).toEqual({ lastReview: selected.lastReview });
      expect(updated?.revisions?.[0]?.comparisons).toEqual(
        updated?.comparisons,
      );
      unsubscribe();
      client.clear();
    });

    it("offers the selected revision's comparisons", () => {
      const { result } = renderPlans({ timeline: makeTimeline(comparisons) });
      expect(result.current.availability).toEqual({
        previousBrief: true,
        lastReview: true,
      });
      expect(
        result.current.comparisonPlan.previousBrief?.narrative,
      ).toBeDefined();
      expect(result.current.comparisonPlan.lastReview?.delta).toBeUndefined();
    });

    it("keeps both raw tables mounted when comparison prose arrives", () => {
      function readPlan(selection: string) {
        const selected: PrSummary["comparisons"] = {
          previousBrief: {
            kind: "available",
            baselineSha: "head-1",
            baselineIndex: 1,
            selection,
            spanSelection: "span-a",
            narrativeAvailable: true,
          },
          lastReview: {
            kind: "available",
            baselineSha: "cp-1",
            selection,
            spanSelection: "span-b",
            deltaAvailable: true,
          },
        };
        return renderPlans({ timeline: makeTimeline(selected) }).result.current
          .comparisonPlan;
      }
      const before = readPlan("pending");
      const after = readPlan("available");
      expect(after.previousBrief?.marks.queryKey).toEqual(
        before.previousBrief?.marks.queryKey,
      );
      expect(after.lastReview?.marks.queryKey).toEqual(
        before.lastReview?.marks.queryKey,
      );
      expect(after.previousBrief?.rawDiff?.queryKey).toEqual(
        before.previousBrief?.rawDiff?.queryKey,
      );
      expect(after.lastReview?.rawDiff?.queryKey).toEqual(
        before.lastReview?.rawDiff?.queryKey,
      );
      expect(after.previousBrief?.narrative?.queryKey).not.toEqual(
        before.previousBrief?.narrative?.queryKey,
      );
      expect(after.lastReview?.delta?.queryKey).not.toEqual(
        before.lastReview?.delta?.queryKey,
      );
    });

    it("reads both raw span diffs as revision spans", () => {
      const { result } = renderPlans({ timeline: makeTimeline(comparisons) });
      const { previousBrief, lastReview } = result.current.comparisonPlan;

      expect(previousBrief?.rawDiff?.queryKey.at(-1)).toBe("revision-span");
      expect(lastReview?.rawDiff?.queryKey.at(-1)).toBe("revision-span");
    });

    it("tells the last-review plan its delta was skipped as too large", () => {
      const skipped: PrSummary["comparisons"] = {
        lastReview: {
          kind: "available",
          baselineSha: "cp-1",
          deltaAvailable: false,
          deltaSkipped: true,
        },
      };

      const { result } = renderPlans({ timeline: makeTimeline(skipped) });

      const lastReview = result.current.comparisonPlan.lastReview;
      expect(lastReview?.deltaSkipped).toBe(true);
      expect(lastReview?.delta).toBeUndefined();
    });

    it("tells the last-review plan no delta is owed for an unchanged span", () => {
      const unchanged: PrSummary["comparisons"] = {
        lastReview: {
          kind: "available",
          baselineSha: "cp-1",
          deltaAvailable: false,
          deltaUnchanged: true,
        },
      };

      const { result } = renderPlans({
        timeline: makeTimeline(unchanged),
      });

      const lastReview = result.current.comparisonPlan.lastReview;
      expect(lastReview?.deltaUnchanged).toBe(true);
      expect(lastReview?.delta).toBeUndefined();
    });

    it("offers no previous brief without marks and says why", () => {
      const unavailable: PrSummary["comparisons"] = {
        previousBrief: {
          kind: "unavailable",
          baselineSha: "head-1",
          baselineIndex: 1,
          reason: "baseline-unavailable",
        },
      };

      const { result } = renderPlans({
        timeline: makeTimeline(unavailable),
      });

      expect(result.current.comparisonPlan.previousBrief).toBeUndefined();
      expect(result.current.availability.previousBrief).toBe(false);
      expect(result.current.previousBriefDisabledReason).toBe(
        "The change since the previous brief could not be read",
      );
    });

    it("a pinned older span must not borrow the current head's baselines", () => {
      const createdAt = "2026-07-06T12:00:00.000Z";
      const revisions = [
        {
          headSha: "head-1",
          baseSha: "base-1",
          headIndex: 1,
          createdAt,
          generatedAt: createdAt,
          comparisons: {},
        },
        {
          headSha: "head-2",
          baseSha: "base-2",
          headIndex: 2,
          createdAt,
          generatedAt: createdAt,
          comparisons,
        },
      ];
      const { result } = renderPlans({
        span: historicalSpan,
        meta: meta({ comparisons, revisions }),
        timeline: resolveDbTimeline(revisions, { rev: 1 }),
      });
      expect(result.current.availability).toEqual({
        previousBrief: false,
        lastReview: false,
      });
    });

    describe("polled envelope", () => {
      // Every tick serves freshly parsed objects; only the query layer can
      // hand the hook the envelope identities it held before.
      async function renderPolledPlans(
        serveTick: (tick: number) => PrComparisons,
      ) {
        const client = new QueryClient();
        let tick = 0;
        const options = {
          ...buildPrMetaQueryOptions("424242", 7),
          queryFn: async (): Promise<PrSummary> => {
            const served = structuredClone(serveTick(tick));
            tick += 1;
            return meta({
              updatedAt: `2026-07-06T12:00:0${String(tick)}.000Z`,
              comparisons: served,
              revisions: [
                {
                  headSha: "head-2",
                  baseSha: "base-2",
                  headIndex: 2,
                  createdAt: "2026-07-06T12:00:00.000Z",
                  generatedAt: "2026-07-06T12:00:00.000Z",
                  comparisons: served,
                },
              ],
            });
          },
        };
        await client.ensureQueryData(options);
        const rendered = renderHook(
          () => {
            const polled = useSuspenseQuery(options).data;
            const timeline = resolveDbTimeline(polled.revisions, {});
            const plans = usePrBriefPlans({
              repoId: "424242",
              prNumber: 7,
              span: currentSpan,
              meta: polled,
              timeline,
              revisionJump: undefined,
            });
            return { meta: polled, plans };
          },
          { wrapper: wrapperWith(client) },
        );
        async function poll() {
          const before = rendered.result.current.meta;
          await act(() =>
            client.refetchQueries({ queryKey: options.queryKey }),
          );
          await waitFor(() => {
            expect(rendered.result.current.meta).not.toBe(before);
          });
        }
        return { result: rendered.result, poll };
      }

      it("keeps the plan's identity across poll ticks with equal envelopes", async () => {
        const { result, poll } = await renderPolledPlans(() => comparisons);
        const first = result.current.plans.comparisonPlan;
        await poll();
        expect(result.current.plans.comparisonPlan).toBe(first);
      });

      it("rebuilds the plan when a tick changes a field the plan reads", async () => {
        const { result, poll } = await renderPolledPlans((tick) => {
          if (tick === 0) {
            return comparisons;
          }
          return {
            ...comparisons,
            previousBrief: {
              kind: "available",
              baselineSha: "head-1",
              baselineIndex: 1,
              narrativeAvailable: false,
            },
          };
        });
        const first = result.current.plans.comparisonPlan;
        expect(first.previousBrief?.narrative).toBeDefined();
        await poll();
        expect(result.current.plans.comparisonPlan).not.toBe(first);
        expect(
          result.current.plans.comparisonPlan.previousBrief?.narrative,
        ).toBeUndefined();
      });
    });
  });

  it("names the repo mentions search on the conversation plan", () => {
    expect(renderPlans({}).result.current.conversationPlan.mentionRepoId).toBe(
      "424242",
    );
  });

  describe("thread resolution", () => {
    it("carries the PR-META capability onto the conversation plan", () => {
      expect(
        renderPlans({}).result.current.conversationPlan.resolution?.canResolve,
      ).toBe(false);
      expect(
        renderPlans({ meta: meta({ viewerCanResolve: true }) }).result.current
          .conversationPlan.resolution?.canResolve,
      ).toBe(true);
    });

    it("routes the transport at this repo + PR, in the requested direction", async () => {
      const { setThreadResolution } = vi.mocked(
        await import("../../conversation/resolve"),
      );
      const { result } = renderPlans({
        meta: meta({ viewerCanResolve: true }),
      });
      void result.current.conversationPlan.resolution?.setResolved(9001, false);
      expect(setThreadResolution).toHaveBeenCalledWith(
        "424242",
        7,
        9001,
        false,
      );
    });

    it("refetches PR META when the capability goes stale on a 403", () => {
      const client = new QueryClient();
      const invalidate = vi.spyOn(client, "invalidateQueries");
      const { result } = renderHook(
        () =>
          usePrBriefPlans({
            repoId: "424242",
            prNumber: 7,
            span: currentSpan,
            meta: meta({ viewerCanResolve: true }),
            timeline: undefined,
            revisionJump: undefined,
          }),
        { wrapper: wrapperWith(client) },
      );
      result.current.conversationPlan.resolution?.refetchCapability();
      // The capability lives on pr-meta: refreshing it is what makes the
      // buttons follow GitHub's answer instead of the boolean that offered them.
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: ["pr-meta", "424242", 7],
      });
    });

    it("is offered on a historical revision too; threads are PR-level", () => {
      const { result } = renderPlans({
        span: historicalSpan,
        meta: meta({ viewerCanResolve: true }),
      });
      expect(result.current.conversationPlan.resolution?.canResolve).toBe(true);
    });
  });
});

it("isolates late reads across retargets, PR switches and logout", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const pr = {
    repo: "octo/hello",
    number: 7,
    title: "t",
    url: "https://github.com/octo/hello/pull/7",
    sha: "head-2",
    description: "",
  };
  const pending = new Map<string, () => void>();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  vi.mocked(apiFetch).mockImplementation((path) => {
    const url = new URL(path, "https://example.org");
    const selection = url.searchParams.get("selection");
    const number = url.pathname.includes("/pulls/8/") ? 8 : 7;
    const id = number + "-" + selection;
    if (url.pathname.endsWith("/marks")) {
      const marks = {
        baselineSha: "cp",
        headSha: pr.sha,
        files: [
          { file: id, addedRanges: [{ start: 1, end: 1 }], removedRanges: [] },
        ],
      };
      return Promise.resolve(Response.json(marks));
    }
    if (url.pathname.endsWith("/delta")) {
      const delta = {
        pr: { ...pr, number },
        baselineSha: "cp",
        headSha: pr.sha,
        baselineIndex: 1,
        headIndex: 2,
        generation: { provider: "anthropic", model: "m", effort: null },
        summary: id,
        commentsAddressed: "none",
        wholePrImpact: "small",
        changedGroups: [],
        chunks: [],
      };
      return new Promise<Response>((resolve) => {
        pending.set(id, () =>
          resolve(
            selection === "replaced"
              ? new Response("{}", { status: 404 })
              : Response.json(delta),
          ),
        );
      });
    }
    return Promise.resolve(
      new Response("diff --git a/" + id + " b/" + id + "\n"),
    );
  });
  const first = { prNumber: 7, base: "base-2", selection: "one" };
  const mounted = renderHook(
    ({ prNumber, base, selection }: typeof first) => {
      const comparisons: PrComparisons = {
        lastReview: {
          kind: "available",
          baselineSha: "cp",
          deltaAvailable: true,
          selection,
          spanSelection: "span-" + selection,
        },
      };
      const { comparisonPlan } = usePrBriefPlans({
        repoId: "424242",
        prNumber,
        span: { head: pr.sha, base },
        timeline: makeTimeline(comparisons, base),
        revisionJump: undefined,
        meta: meta({ prNumber, baseSha: base }),
      });
      return useFixtureComparisonOverlay(comparisonPlan);
    },
    { wrapper: wrapperWith(client), initialProps: first },
  );
  const { result, rerender } = mounted;
  await waitFor(() => expect(pending.has("7-one")).toBe(true));
  rerender({ ...first, base: "other", selection: "two" });
  await waitFor(() => expect(pending.has("7-two")).toBe(true));
  rerender(first);
  await act(async () => {
    pending.get("7-two")?.();
  });
  expect(result.current.delta).toBeNull();
  await act(async () => {
    pending.get("7-one")?.();
  });
  await waitFor(() => expect(result.current.delta?.summary).toBe("7-one"));
  expect(result.current.marks?.files[0]?.file).toBe("7-span-one");
  const rows = result.current.activeRawSpanDiff!;
  await waitFor(() =>
    expect(client.getQueryData(rows.queryKey)).toContain("7-span-one"),
  );
  rerender({ ...first, selection: "replaced" });
  await waitFor(() => expect(pending.has("7-replaced")).toBe(true));
  rerender({ ...first, prNumber: 8 });
  await act(async () => {
    pending.get("7-replaced")?.();
  });
  await waitFor(() =>
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["pr-meta", "424242", 7],
      exact: true,
    }),
  );
  expect(result.current.delta).toBeNull();
  await waitFor(() =>
    expect(result.current.marks?.files[0]?.file).toBe("8-span-one"),
  );
  expect(
    client.getQueryData(result.current.activeRawSpanDiff!.queryKey),
  ).toBeUndefined();
  mounted.unmount();
  client.clear();
  await act(async () => {
    pending.get("8-one")?.();
  });
  expect(client.getQueryCache().getAll()).toHaveLength(0);
  vi.mocked(apiFetch).mockReset();
});

it("binds both spans and rejects stale history", () => {
  const comparisons: PrComparisons = {
    previousBrief: {
      kind: "available",
      baselineSha: "head-1",
      baselineIndex: 1,
      narrativeAvailable: true,
      selection: "narrative-a",
    },
    lastReview: {
      kind: "available",
      baselineSha: "checkpoint",
      deltaAvailable: true,
      selection: "delta-b",
    },
  };
  const createdAt = "2026-07-06T12:00:00.000Z";
  const revisions = [
    {
      headSha: "head-1",
      baseSha: "base-1",
      headIndex: 1,
      createdAt,
      generatedAt: createdAt,
      comparisons: {},
    },
    {
      headSha: "head-2",
      baseSha: "base-2",
      headIndex: 2,
      createdAt,
      generatedAt: createdAt,
      comparisons,
    },
  ];
  const timeline = resolveDbTimeline(revisions, {});
  const plan = renderPlans({ timeline }).result.current.comparisonPlan;
  expect(plan.previousBrief?.highlightSpan).toEqual({
    comparison: "previous",
    baseline: "head-1",
    previousBase: "base-1",
    head: "head-2",
    base: "base-2",
    headIndex: 2,
  });
  expect(plan.lastReview?.highlightSpan).toMatchObject({
    comparison: "review",
    baseline: "checkpoint",
    previousBase: "base-2",
  });
  for (const bounds of [
    { timeline, meta: meta({ headSha: "head-3" }) },
    { timeline, meta: meta({ baseSha: "base-3" }) },
    { timeline: resolveDbTimeline(revisions, { rev: 3 }) },
    { timeline, span: { head: "head-2", base: "retarget" } },
  ]) {
    const unavailable = renderPlans(bounds).result.current.comparisonPlan;
    expect(unavailable.previousBrief?.highlightSpan).toBeUndefined();
    expect(unavailable.lastReview?.highlightSpan).toBeUndefined();
  }
});

it("uses the Checkpoint’s latest base on a returning live head", () => {
  const createdAt = "2026-07-06T12:00:00.000Z";
  const comparisons: PrComparisons = {
    lastReview: {
      kind: "available",
      baselineSha: "checkpoint",
      baselineIndex: 3,
      deltaAvailable: true,
      selection: "delta-live",
    },
    previousBrief: {
      kind: "available",
      baselineSha: "checkpoint",
      baselineIndex: 1,
      narrativeAvailable: true,
      selection: "narrative-old",
    },
  };
  const timeline = resolveDbTimeline(
    [
      {
        headSha: "checkpoint",
        baseSha: "earlier",
        headIndex: 1,
        createdAt,
        generatedAt: createdAt,
        comparisons: {},
      },
      {
        headSha: "head-2",
        baseSha: "base-2",
        headIndex: 2,
        createdAt,
        generatedAt: createdAt,
        comparisons,
      },
      {
        headSha: "checkpoint",
        baseSha: "latest",
        headIndex: 3,
        createdAt,
        generatedAt: createdAt,
        comparisons: {},
      },
    ],
    { rev: 2 },
  );
  const plan = renderPlans({ timeline }).result.current.comparisonPlan;
  expect(plan.lastReview?.highlightSpan?.previousBase).toBe("latest");
  expect(plan.previousBrief?.highlightSpan?.previousBase).toBe("earlier");
});
