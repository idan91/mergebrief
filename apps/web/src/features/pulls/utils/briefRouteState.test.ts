// Wait-UX state machine matrix. Render trigger = artifact EXISTS, never
// status==="succeeded".
import { describe, expect, it } from "vitest";
import { WaitReasons } from "contract";
import {
  comparisonsWarming,
  deriveBriefRouteState,
  resolveMetaPollMs,
  selectBriefRouteState,
  shouldPollMeta,
} from "./briefRouteState";
import { resolveDbTimeline } from "./dbTimeline";
import { makePrSummary } from "../test-utils";
import type { GenerationSummary, PrSummary, RevisionSummary } from "../types";

function meta(overrides: Partial<PrSummary>): PrSummary {
  return makePrSummary({ headSha: "head-2", ...overrides });
}

function generation(overrides: Partial<GenerationSummary>): GenerationSummary {
  return {
    status: "running",
    attempts: 0,
    updatedAt: "2026-07-06T12:00:00.000Z",
    ...overrides,
  };
}

describe("deriveBriefRouteState", () => {
  it("waits on the pull request's own span while the first Brief runs", () => {
    const state = deriveBriefRouteState(
      meta({
        headBriefStored: false,
        baseSha: "b2",
        headSha: "head-2",
        generation: generation({ status: "running", phase: "generating" }),
      }),
    );
    expect(state).toEqual({
      kind: "waiting",
      status: "running",
      phase: "generating",
      span: { base: "b2", head: "head-2" },
    });
  });

  it("a known span renders while generation runs: the artifact beats status", () => {
    const state = deriveBriefRouteState(
      meta({
        headBriefStored: true,
        baseSha: "b2",
        headSha: "head-2",
        generation: generation({ status: "running", phase: "delta-warmup" }),
      }),
    );
    expect(state).toEqual({
      kind: "render",
      span: { base: "b2", head: "head-2" },
    });
  });

  it("no generation row and no brief lands on the empty activation hint", () => {
    expect(deriveBriefRouteState(meta({}))).toEqual({
      kind: "empty",
    });
  });

  it("pending and running wait with phase; span undefined while base unknown", () => {
    const state = deriveBriefRouteState(
      meta({ generation: generation({ status: "pending" }) }),
    );
    expect(state).toMatchObject({
      kind: "waiting",
      status: "pending",
      span: undefined,
    });

    const running = deriveBriefRouteState(
      meta({
        generation: generation({ status: "running", phase: "generating" }),
      }),
    );
    expect(running).toMatchObject({ kind: "waiting", phase: "generating" });
  });

  it("a pending wait carries the wait reason the meta reports", () => {
    const state = deriveBriefRouteState(
      meta({
        generation: generation({
          status: "pending",
          waitReason: WaitReasons.WAITING_FOR_SLOT,
        }),
      }),
    );

    expect(state).toMatchObject({
      kind: "waiting",
      waitReason: WaitReasons.WAITING_FOR_SLOT,
    });
  });

  it("failed → failure code + sanitized detail + attempts", () => {
    const state = deriveBriefRouteState(
      meta({
        generation: generation({
          status: "failed",
          errorCode: "unknown",
          errorDetail: "boom",
          attempts: 2,
        }),
      }),
    );
    expect(state).toEqual({
      kind: "failed",
      errorCode: "unknown",
      errorDetail: "boom",
      attempts: 2,
    });
  });

  it("superseded stays superseded while the newer revision is coming", () => {
    const state = deriveBriefRouteState(
      meta({ generation: generation({ status: "superseded" }) }),
    );
    expect(state).toEqual({ kind: "superseded" });
  });

  it("capped carries the skip time and is never a fake failure", () => {
    const state = deriveBriefRouteState(
      meta({
        generation: generation({
          status: "capped",
          updatedAt: "2026-08-03T18:30:00.000Z",
        }),
      }),
    );
    expect(state).toEqual({
      kind: "capped",
      cappedAt: "2026-08-03T18:30:00.000Z",
    });
  });

  it("capped carries the runs a refused large run needed", () => {
    const state = deriveBriefRouteState(
      meta({
        generation: generation({
          status: "capped",
          updatedAt: "2026-08-03T18:30:00.000Z",
          cappedUnits: { needed: 9, left: 4, cap: 20 },
        }),
      }),
    );
    expect(state).toEqual({
      kind: "capped",
      cappedAt: "2026-08-03T18:30:00.000Z",
      units: { needed: 9, left: 4, cap: 20 },
    });
  });

  it("a status this bundle predates reads empty and ends the fast poll", () => {
    const unknown = meta({
      generation: generation({ status: "unknown" }),
      headBriefStored: false,
    });

    expect(deriveBriefRouteState(unknown)).toEqual({
      kind: "empty",
    });
    expect(shouldPollMeta(unknown)).toBe(false);
    expect(comparisonsWarming({ ...unknown, headBriefStored: true })).toBe(
      false,
    );
  });

  it("a closed installation PR's superseded row ends the fast poll", () => {
    const superseded = generation({ status: "superseded" });
    const closed = meta({ generation: superseded, state: "closed" });
    const closedUrlRow = { ...closed, appInstalled: false };

    expect(shouldPollMeta({ ...closed, appInstalled: true })).toBe(false);
    expect(shouldPollMeta(closedUrlRow)).toBe(true);
  });

  it("an awaiting-trigger head reads its own state and ends the fast poll", () => {
    const awaiting = meta({
      generation: generation({ status: "awaiting-trigger" }),
      headBriefStored: false,
    });

    expect(deriveBriefRouteState(awaiting)).toEqual({
      kind: "awaiting-trigger",
    });
    expect(shouldPollMeta(awaiting)).toBe(false);
  });

  it("a held head reads its own state with its unmet conditions", () => {
    const ready = { kind: "ready-for-review", setBy: "repo" } as const;
    const held = meta({
      generation: generation({ status: "held", unmetConditions: [ready] }),
    });

    expect(deriveBriefRouteState(held)).toEqual({
      kind: "held",
      unmetConditions: [ready],
      unmetConditionsPartial: false,
    });
    expect(shouldPollMeta(held)).toBe(false);
  });

  it("a held head whose list was read in part says so", () => {
    const ready = { kind: "ready-for-review", setBy: "repo" } as const;
    const held = meta({
      generation: generation({
        status: "held",
        unmetConditions: [ready],
        unmetConditionsPartial: true,
      }),
    });

    expect(deriveBriefRouteState(held)).toEqual({
      kind: "held",
      unmetConditions: [ready],
      unmetConditionsPartial: true,
    });
  });

  it("a held head the server names no conditions for still reads held", () => {
    const held = meta({ generation: generation({ status: "held" }) });

    expect(deriveBriefRouteState(held)).toEqual({
      kind: "held",
      unmetConditions: [],
      unmetConditionsPartial: false,
    });
  });

  it("a null-base row with a brief at its head warms and settles", () => {
    const nullBase = { briefAvailable: false, headBriefStored: true };
    const running = meta({ ...nullBase, generation: generation({}) });
    const superseded = meta({
      ...nullBase,
      generation: generation({ status: "superseded" }),
    });

    expect(comparisonsWarming(running)).toBe(true);
    expect(shouldPollMeta(superseded)).toBe(false);
  });

  it("renders a null-base row's head brief over its failed rerun", () => {
    const failed = meta({
      briefAvailable: false,
      headBriefStored: true,
      baseSha: "base-a",
      generation: generation({ status: "failed" }),
    });

    expect(deriveBriefRouteState(failed)).toEqual({
      kind: "render",
      span: { base: "base-a", head: "head-2" },
    });
  });

  it("succeeded but artifact missing → empty, never an infinite wait", () => {
    const state = deriveBriefRouteState(
      meta({
        generation: generation({ status: "succeeded" }),
        headBriefStored: false,
      }),
    );
    expect(state).toEqual({ kind: "empty" });
  });
});

describe("shouldPollMeta", () => {
  it("polls while pending or running even once the brief renders", () => {
    expect(
      shouldPollMeta(meta({ generation: generation({ status: "pending" }) })),
    ).toBe(true);
    expect(
      shouldPollMeta(
        meta({
          headBriefStored: true,
          generation: generation({ status: "running" }),
        }),
      ),
    ).toBe(true);
  });

  it("polls a superseded row until its replacement's brief lands", () => {
    expect(
      shouldPollMeta(
        meta({ generation: generation({ status: "superseded" }) }),
      ),
    ).toBe(true);
    expect(
      shouldPollMeta(
        meta({
          headBriefStored: true,
          generation: generation({ status: "superseded" }),
        }),
      ),
    ).toBe(false);
  });

  it("never polls a capped row: the skip is terminal, nothing is coming", () => {
    expect(
      shouldPollMeta(meta({ generation: generation({ status: "capped" }) })),
    ).toBe(false);
  });

  it("polls the viewer's OWN draft: external ready flips must propagate", () => {
    expect(
      shouldPollMeta(
        meta({
          draft: true,
          viewerIsAuthor: true,
          headBriefStored: true,
          generation: generation({ status: "succeeded" }),
        }),
      ),
    ).toBe(true);
    // Someone ELSE's draft does not poll: no draft-keyed affordances there;
    // a flip INTO own-draft arrives via the focus refetch, as before.
    expect(
      shouldPollMeta(
        meta({
          draft: true,
          viewerIsAuthor: false,
          headBriefStored: true,
          generation: generation({ status: "succeeded" }),
        }),
      ),
    ).toBe(false);
    // The same settled meta without the draft flag does not poll either.
    expect(
      shouldPollMeta(
        meta({
          draft: false,
          viewerIsAuthor: true,
          headBriefStored: true,
          generation: generation({ status: "succeeded" }),
        }),
      ),
    ).toBe(false);
  });

  it("polls while lastReview is pending after the generation is terminal", () => {
    expect(
      shouldPollMeta(
        meta({
          headBriefStored: true,
          generation: generation({ status: "succeeded" }),
          comparisons: {
            lastReview: { kind: "unavailable", reason: "pending" },
          },
        }),
      ),
    ).toBe(true);
    // Other lastReview states never keep the poll alive on their own.
    expect(
      shouldPollMeta(
        meta({
          headBriefStored: true,
          generation: generation({ status: "succeeded" }),
          comparisons: {
            lastReview: {
              kind: "unavailable",
              reason: "baseline-unavailable",
            },
          },
        }),
      ),
    ).toBe(false);
    expect(
      shouldPollMeta(
        meta({
          headBriefStored: true,
          generation: generation({ status: "succeeded" }),
          comparisons: {
            lastReview: {
              kind: "available",
              deltaAvailable: true,
              baselineSha: "cp-1",
            },
          },
        }),
      ),
    ).toBe(false);
  });

  it("off for terminal success/failure and for no generation", () => {
    expect(shouldPollMeta(meta({}))).toBe(false);
    expect(
      shouldPollMeta(meta({ generation: generation({ status: "succeeded" }) })),
    ).toBe(false);
    expect(
      shouldPollMeta(meta({ generation: generation({ status: "failed" }) })),
    ).toBe(false);
  });
});

describe("comparisonsWarming", () => {
  it("true only while the rendered brief's generation is still non-terminal", () => {
    expect(
      comparisonsWarming(
        meta({
          headBriefStored: true,
          generation: generation({ status: "running" }),
        }),
      ),
    ).toBe(true);
    expect(
      comparisonsWarming(
        meta({
          headBriefStored: true,
          generation: generation({ status: "succeeded" }),
        }),
      ),
    ).toBe(false);
    expect(
      comparisonsWarming(
        meta({ generation: generation({ status: "running" }) }),
      ),
    ).toBe(false);
  });
});

describe("resolveMetaPollMs", () => {
  const running = generation({ status: "running" });
  const healthy = { error: null, dataUpdatedAt: 1_000_000, errorUpdatedAt: 0 };
  const dropped = { ...healthy, error: new TypeError("Failed to fetch") };

  it("re-reads every second while the head's brief is being written", () => {
    expect(resolveMetaPollMs(meta({ generation: running }), healthy)).toBe(
      1_000,
    );
  });

  it("falls back to four seconds after a read that failed", () => {
    expect(resolveMetaPollMs(meta({ generation: running }), dropped)).toBe(
      4_000,
    );
  });

  it.each([
    ["a queued head", { generation: generation({ status: "pending" }) }],
    [
      "comparisons that run after the brief is stored",
      { generation: running, briefAvailable: false, headBriefStored: true },
    ],
    [
      "the reader's own settled draft",
      {
        generation: generation({ status: "succeeded" }),
        draft: true,
        viewerIsAuthor: true,
      },
    ],
  ])("re-reads every four seconds for %s", (_label, overrides) => {
    expect(resolveMetaPollMs(meta(overrides), healthy)).toBe(4_000);
  });

  it("keeps a thirty second poll for a run with nothing left to run it", () => {
    const stalled = generation({
      status: "running",
      waitReason: WaitReasons.STALLED,
    });

    expect(resolveMetaPollMs(meta({ generation: stalled }), healthy)).toBe(
      30_000,
    );
  });

  it("keeps a thirty second poll once nothing is in flight", () => {
    const settled = meta({
      headBriefStored: true,
      generation: generation({ status: "succeeded" }),
    });

    expect(resolveMetaPollMs(settled, healthy)).toBe(30_000);
    expect(resolveMetaPollMs(settled, dropped)).toBe(30_000);
  });
});

describe("selectBriefRouteState", () => {
  const storedRevision: RevisionSummary = {
    headSha: "head-1",
    baseSha: "base-1",
    headIndex: 1,
    createdAt: "2026-07-06T12:00:00.000Z",
    generatedAt: "2026-07-06T12:00:00.000Z",
    comparisons: {},
  };
  const newerHeadPending = meta({
    headSha: "head-2",
    headBriefStored: false,
    generation: generation({ status: "pending" }),
    revisions: [storedRevision],
  });

  it.each(["pending", "failed", "awaiting-trigger"] as const)(
    "keeps the stored brief on screen while a newer head is %s",
    (status) => {
      const newer = meta({
        ...newerHeadPending,
        generation: generation({ status }),
      });
      const timeline = resolveDbTimeline(newer.revisions, undefined);

      expect(selectBriefRouteState(newer, timeline, undefined)).toEqual({
        kind: "render",
        span: { base: "base-1", head: "head-1" },
      });
    },
  );

  it("renders a stored rev whose head is generating again", () => {
    const reset = meta({
      headSha: "head-1",
      headBriefStored: false,
      generation: generation({ status: "pending" }),
      revisions: [
        storedRevision,
        { ...storedRevision, headSha: "head-2", headIndex: 2 },
      ],
    });

    expect(
      selectBriefRouteState(reset, resolveDbTimeline(reset.revisions, 1), 1),
    ).toEqual({ kind: "render", span: { base: "base-1", head: "head-1" } });
    expect(
      selectBriefRouteState(reset, resolveDbTimeline(reset.revisions, 3), 3),
    ).toMatchObject({ kind: "waiting" });
  });

  it("shows the awaiting card when a link names the gated push", () => {
    const gated = meta({
      ...newerHeadPending,
      generation: generation({ status: "awaiting-trigger" }),
    });
    const timeline = resolveDbTimeline(gated.revisions, 2);

    expect(selectBriefRouteState(gated, timeline, 2)).toEqual({
      kind: "awaiting-trigger",
    });
  });

  it("waits when a link names the next revision that is still generating", () => {
    const timeline = resolveDbTimeline(newerHeadPending.revisions, 2);

    expect(selectBriefRouteState(newerHeadPending, timeline, 2)).toMatchObject({
      kind: "waiting",
      status: "pending",
    });
  });
});
