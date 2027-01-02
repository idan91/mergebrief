// @vitest-environment jsdom
// The own-draft Brief view: one Brief view for every viewer, with the author
// surface as state-derived affordances inside it. This suite pins that
// contract through the rendered screen: the state is visibly labeled and
// non-dismissible, submit machinery and receipt are HIDDEN rather than
// broken, risk flags are a read-only mirror, chunk tracking and drafting stay
// available, and flipping draft=false under a live session brings the
// reviewer view back.
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { DraftCommentStatus } from "types/comments";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";
import { resetMediaQueries, setMediaQueryMatches } from "@web/test/setup";
import { appI18n } from "../../../../../i18n/I18nProvider";

import {
  ANNOUNCE_CLEAR_MS,
  type ReviewSessionPayload,
  type SessionReadSource,
} from "../../../../review/session";
import { makeSessionReadDriver } from "../../../../review/utils";
import { OWN_DRAFT_STALE_COMPOSER_REASON_KEY } from "./consts";
import { POST_COMMENT_COPY_KEYS } from "./drafts/useOwnDraftFlow";
import type { OwnDraftPlan } from "./types";
import { markReadyBatchFailureCopy } from "./utils";
import type {
  Brief,
  MarkReadyResult,
  PostCommentResult,
} from "../../../model/types";
import { briefFixture, mountBriefView } from "@web/features/brief/test-utils";

afterEach(() => {
  cleanup();
  seededDrafts = [];
  vi.useRealTimers();
});

function noop(): void {
  return undefined;
}

/** The session the next render loads, seeded per test like the loader would. */
let seededDrafts: ReviewSessionPayload["draftComments"] = [];

function seedDrafts(drafts: ReviewSessionPayload["draftComments"]): void {
  seededDrafts = drafts;
}

function buildSessionPayload(): ReviewSessionPayload {
  return {
    materialized: false,
    attention: [],
    reviewOutcome: "comment",
    draftComments: seededDrafts,
    readMarks: [],
    reclassifications: [],
    dispositions: [],
    submittedReviewIds: [],
  };
}

const CHIP_COPY = "Self-review: your draft";
/** A three-draft batch announces once per draft plus its summary. */
const BATCH_ANNOUNCES = 4;
/** Long enough for every clear-then-set announce tick a batch queues. */
const ANNOUNCE_TICKS_MS = BATCH_ANNOUNCES * ANNOUNCE_CLEAR_MS;

/** The Modal wrapper's open/closed state for the overlay containing `text`. */
function overlayState(text: string): string | undefined | null {
  return screen
    .getByText(text)
    .closest("[data-state]")
    ?.getAttribute("data-state");
}

/** The terminal-slot CTA across its idle/pending labels (never the modal's). */
function markReadyCta(): HTMLButtonElement {
  return screen.getByRole("button", {
    name: /^mark ready for review$|^marking ready/i,
  }) as HTMLButtonElement;
}

/** A review comment anchored on `chunkId`, session-store seeding shape. */
/** One draft on a fixture chunk, addressed the way the wire addresses it. */
function comment(
  id: string,
  chunkId: "chunk-a" | "chunk-b",
  status: DraftCommentStatus,
): ReviewSessionPayload["draftComments"][number] {
  const anchor =
    chunkId === "chunk-a"
      ? { filePath: "src/leak.ts", startLine: 10 }
      : { filePath: "src/leak.test.ts", startLine: 1 };
  return {
    id,
    kind: "line",
    filePath: anchor.filePath,
    side: "new",
    startLine: anchor.startLine,
    endLine: anchor.startLine,
    body: `${id} body`,
    status,
  };
}

/** The same Brief with an empty risk surface, the zero-flag bypass case. */
const flaglessBrief: Brief = {
  ...briefFixture,
  chunks: briefFixture.chunks.map((chunk) => ({ ...chunk, riskSurface: [] })),
};

/** The intent check has one line to raise in Mark ready. */
const briefWithGaps: Brief = {
  ...briefFixture,
  intentCheck: {
    ticketUrls: ["https://tracker.example/T-1"],
    ticketTitles: [],
    specificity: "precise",
    scopeNote: "",
    accomplished: [],
    statedButMissing: [
      {
        intent: "add the docs",
        quote: "document it",
        sourceUrl: "https://tracker.example/T-1",
        groupIds: [],
        acknowledged: false,
      },
    ],
    doneButUnstated: [],
    deviations: [],
    maskedFixes: [],
  },
};

/** Every render reads the session the drafts were seeded into. */
async function renderBriefView(
  ownDraft: OwnDraftPlan | undefined,
  brief: Brief = briefFixture,
  staleHead = false,
  sessionReads?: SessionReadSource,
) {
  const view = await mountBriefView({
    brief,
    ownDraft,
    session: buildSessionPayload(),
    sessionReads,
    staleHead,
  });
  return {
    rerenderWith: (plan: OwnDraftPlan | undefined) =>
      view.rerender({ ownDraft: plan, session: buildSessionPayload() }),
    switchBriefWith: (briefId: string, plan: OwnDraftPlan | undefined) =>
      view.rerender({
        briefId,
        ownDraft: plan,
        session: buildSessionPayload(),
      }),
  };
}

interface HeldPosts {
  postComment: (draftId: string) => Promise<PostCommentResult>;
  settleNext: (result: PostCommentResult) => Promise<void>;
}

/** A post transport whose posts stay in flight until the test settles each. */
function holdPosts(): HeldPosts {
  const waiting: Array<(result: PostCommentResult) => void> = [];
  return {
    postComment: vi.fn(
      (_draftId: string) =>
        new Promise<PostCommentResult>((resolve) => {
          waiting.push(resolve);
        }),
    ),
    settleNext: async (result) => {
      const settle = waiting.shift();
      if (settle === undefined) {
        throw new Error("no post is in flight");
      }
      await act(async () => {
        settle(result);
        await Promise.resolve();
      });
    },
  };
}

async function startBatch(draftCount: number): Promise<void> {
  fireEvent.click(markReadyCta());
  fireEvent.click(
    await screen.findByRole("checkbox", {
      name: new RegExp(`post my ${String(draftCount)} draft comments`, "i"),
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Mark ready anyway" }));
}

describe("own-draft Brief view", () => {
  it("keeps the composer read-only on a stale own-draft view", async () => {
    // Post-now exists only at the current head, so a stale-staged draft would
    // have no exit, the composer blocks with a reachable reason. A stale
    // REVIEWER view stays writable (its exit is Submit behind the receipt ack).
    // `{}` mirrors real plumbing: off the current head the plan carries no
    // actions (usePrBriefPlans withholds markReady/postComment).
    await renderBriefView({}, briefFixture, true);
    expect(
      screen.getAllByText(appI18n.t(OWN_DRAFT_STALE_COMPOSER_REASON_KEY))
        .length,
    ).toBeGreaterThan(0);
    cleanup();
    await renderBriefView(undefined, briefFixture, true);
    expect(
      screen.queryByText(appI18n.t(OWN_DRAFT_STALE_COMPOSER_REASON_KEY)),
    ).toBeNull();
  });

  it("explains the write lock before suggesting marking a draft ready", async () => {
    const reason = "Switch to the current revision first.";
    await mountBriefView({
      brief: briefFixture,
      ownDraft: {},
      session: buildSessionPayload(),
      readOnly: { reason },
    });
    const region = screen.getAllByRole("region", { name: /risk surface/i })[0]!;
    expect(region.textContent).toContain(reason);
    expect(
      screen.queryByText(/mark this draft ready for review to act on flags/i),
    ).toBeNull();
  });

  it("hides submit and disposition controls, mirrors the risk flags", async () => {
    await renderBriefView({ markReady: vi.fn() });

    expect(
      screen.queryByRole("button", { name: /^submit review$/i }),
    ).toBeNull();
    expect(screen.queryByText(/review receipt/i)).toBeNull();
    expect(screen.queryByText(/before you submit/i)).toBeNull();

    expect(
      screen.getAllByText(/mark this draft ready for review to act on flags/i)
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText("No tests").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Addressed" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^dismiss/i })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /address selected/i }),
    ).toBeNull();
    for (const box of screen.getAllByRole("checkbox", {
      name: /select flags on/i,
    })) {
      expect(box).toHaveProperty("disabled", true);
    }
  });

  it("progress reaches 100% from chunk read-through alone", async () => {
    await renderBriefView({ markReady: vi.fn() });
    // View every chunk, with dispositions unreachable, chunks are the whole
    // denominator; counting flags would cap this below 100% forever.
    for (const viewed of screen.getAllByText("Viewed")) {
      const input = viewed.closest("label")?.querySelector("input");
      if (input) {
        fireEvent.click(input);
      }
    }
    // Progress rides a scaleX factor: 100% ≙ --progress-scale: 1.
    const bar = document.querySelector('header div[style*="--progress-scale"]');
    expect(bar?.getAttribute("style")).toContain("--progress-scale: 1");
  });

  it("mark-ready gate: flags on the Brief open the modal, nothing posted", async () => {
    const markReady = vi.fn();
    await renderBriefView({ markReady });
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    expect(screen.getByText("Before marking ready")).toBeTruthy();
    expect(markReady).toHaveBeenCalledTimes(0);
    // "Mark ready anyway", one click runs the mutation.
    fireEvent.click(screen.getByRole("button", { name: "Mark ready anyway" }));
    expect(markReady).toHaveBeenCalledTimes(1);
  });

  it("mark-ready gate: intent gaps or tensions alone never open the modal", async () => {
    // A flagless, draft-free Brief that DOES carry precise stated-but-missing
    // asks AND a precise unacknowledged deviation. The intent check is the
    // AI's fallible read; both kinds of finding surface as secondary lines
    // inside the gate, but neither may ever be the thing that OPENS it, the
    // CTA still acts directly. Adding `|| intentTensionCount > 0` to
    // `requestMarkReady` must fail here, never part of the gate's open
    // condition.
    const intentGapBrief: Brief = {
      ...flaglessBrief,
      intentCheck: {
        ticketUrls: ["https://tracker.example/T-1"],
        ticketTitles: [],
        specificity: "precise",
        scopeNote: "",
        accomplished: [],
        statedButMissing: [
          {
            intent: "document the endpoint",
            quote: "and document it",
            sourceUrl: "https://tracker.example/T-1",
            groupIds: [],
            acknowledged: false,
          },
        ],
        doneButUnstated: [],
        deviations: [
          {
            intent: "silent reversal",
            quote: "keep the cache",
            sourceUrl: "https://tracker.example/T-1",
            groupIds: ["g1"],
            acknowledged: false,
          },
        ],
        maskedFixes: [],
      },
    };
    const markReady = vi.fn(() =>
      Promise.resolve<MarkReadyResult>({ kind: "ready" }),
    );
    await renderBriefView({ markReady }, intentGapBrief);
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    expect(screen.queryByText("Before marking ready")).toBeNull();
    expect(markReady).toHaveBeenCalledTimes(1);
  });

  it("mark-ready gate: the intent line closes the gate, expands the bar", async () => {
    // The gate opens because of the flags (briefFixture carries them); the
    // intent line rides inside, proving the caller's computed intentGapCount
    // flows through. Clicking it dismisses the gate and, after
    // the deferred handle fires, scrolls the author to the EXPANDED intent bar,
    // pinning the full jumpToIntentGapsFromGate glue (setFocusMode, the
    // deferred expand and the scroll to target), not just the close.
    vi.useFakeTimers();
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    await renderBriefView({ markReady: vi.fn() }, briefWithGaps);
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    // Scope to the mark-ready modal (several dialogs exist in the tree).
    const gate = screen
      .getByText("Before marking ready")
      .closest("[data-state]");
    expect(gate?.getAttribute("data-state")).toBe("open");
    // The bar is mounted (story/full/non-focus default) but collapsed.
    const barToggle = screen.getByRole("button", { name: /intent check/i });
    expect(barToggle).toHaveProperty("ariaExpanded", "false");

    fireEvent.click(screen.getByText("1 stated ask not found in the diff"));
    // The Modal keeps its DOM but goes inert/closed; the gate is dismissed.
    expect(gate?.getAttribute("data-state")).toBe("closed");
    // The deferred expand and the scroll to target fire on the next tick.
    act(() => {
      vi.runOnlyPendingTimers();
    });
    expect(barToggle).toHaveProperty("ariaExpanded", "true");
    expect(scrollIntoView).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("mark-ready gate: the intent line leaves Changes only", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const comparisonPlan = {
      previousBrief: {
        marks: {
          queryKey: ["test-intent-marks"],
          queryFn: () =>
            Promise.resolve({
              baselineSha: "prev1234",
              headSha: briefFixture.pr.sha,
              baselineLabel: "previous-brief" as const,
              baselineIndex: 1,
              files: [],
            }),
        },
      },
    };
    const view = await mountBriefView({
      brief: briefWithGaps,
      ownDraft: { markReady: vi.fn() },
      comparisonPlan,
      searchParams: { view: "changes", compare: "previous-brief" },
      exitChangesScope: () =>
        view.rerender({
          searchParams: { view: "full", compare: "previous-brief" },
        }),
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    fireEvent.click(screen.getByText("1 stated ask not found in the diff"));

    const barToggle = await screen.findByRole("button", {
      name: /intent check/i,
    });
    await waitFor(() =>
      expect(barToggle.getAttribute("aria-expanded")).toBe("true"),
    );
  });

  it("mark-ready gate: the tension line excludes acknowledged deviations", async () => {
    // The caller derives the count, so this pins the derivation itself, not
    // just the modal's rendering. An acknowledged deviation is a
    // reversal the PR description already owns, nudging the author about
    // their own words at the gate would be nagging, so it must not count.
    const briefWithTensions: Brief = {
      ...briefFixture,
      intentCheck: {
        ticketUrls: ["https://tracker.example/T-1"],
        ticketTitles: [],
        specificity: "precise",
        scopeNote: "",
        accomplished: [],
        statedButMissing: [],
        doneButUnstated: [],
        deviations: [
          {
            intent: "silent reversal",
            quote: "keep the cache",
            sourceUrl: "https://tracker.example/T-1",
            groupIds: ["g1"],
            acknowledged: false,
          },
          {
            intent: "reversal the description owns",
            quote: "keep the cache",
            sourceUrl: "https://tracker.example/T-1",
            groupIds: ["g1"],
            acknowledged: true,
          },
        ],
        maskedFixes: [
          {
            intent: "claims the flake is fixed but only skips it",
            quote: "fixes the flaky test",
            sourceUrl: "https://tracker.example/T-1",
            groupIds: ["g1"],
            acknowledged: false,
          },
        ],
      },
    };
    await renderBriefView({ markReady: vi.fn() }, briefWithTensions);
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    // 1 unacknowledged deviation + 1 masked fixes = 2. The
    // acknowledged deviation is excluded, so this is NOT 3.
    expect(screen.getByText("2 intent tensions flagged")).toBeTruthy();
    // The gap line stays absent, the two lines are independent.
    expect(screen.queryByText(/stated ask.* not found/)).toBeNull();
  });

  it("mark-ready gate: unposted drafts open the gate with the batch checkbox", async () => {
    // A flags-only bypass would skip the gate on a zero-flag brief, leaving
    // the post-my-drafts checkbox unreachable, drafts silently stay local
    // while the PR goes ready. Drafts alone must open the gate.
    seedDrafts([
      comment("c1", "chunk-a", "draft"),
      comment("c2", "chunk-b", "draft"),
    ]);
    const markReady = vi.fn(() =>
      Promise.resolve<MarkReadyResult>({ kind: "ready" }),
    );
    const postComment = vi.fn((_draftId: string) =>
      Promise.resolve<PostCommentResult>({ kind: "posted", commentId: 1 }),
    );
    await renderBriefView({ markReady, postComment }, flaglessBrief);
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    // The gate opened, nothing posted, nothing marked ready yet…
    expect(screen.getByText("Before marking ready")).toBeTruthy();
    expect(markReady).toHaveBeenCalledTimes(0);
    // …with the drafts-focused advisory, NOT risk-flag copy over an empty list.
    expect(
      await screen.findByText("You have 2 unposted draft comments."),
    ).toBeTruthy();
    expect(screen.queryByText(/these risk flags/i)).toBeNull();

    // The checkbox is reachable and the batch works end to end.
    fireEvent.click(
      screen.getByRole("checkbox", { name: /post my 2 draft comments/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Mark ready anyway" }));
    await waitFor(() => expect(markReady).toHaveBeenCalledTimes(1));
    expect(postComment).toHaveBeenCalledTimes(2);
  });

  it("a gate whose drafts left elsewhere lets Mark ready run again", async () => {
    seedDrafts([comment("c1", "chunk-a", "draft")]);
    const reads = makeSessionReadDriver();
    const markReady = vi.fn(() =>
      Promise.resolve<MarkReadyResult>({ kind: "ready" }),
    );
    await renderBriefView({ markReady }, flaglessBrief, false, reads.source);
    fireEvent.click(markReadyCta());
    expect(
      await screen.findByText("You have 1 unposted draft comment."),
    ).toBeTruthy();

    act(() => {
      reads.startRead();
      reads.landRead({ ...buildSessionPayload(), draftComments: [] });
    });
    await waitFor(() =>
      expect(screen.queryByText("Before marking ready")).toBeNull(),
    );

    fireEvent.keyDown(window, { key: "?" });
    expect(overlayState("Keyboard shortcuts")).toBe("open");
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(markReadyCta());
    await waitFor(() => expect(markReady).toHaveBeenCalledTimes(1));
  });

  it("counts a post-now as a session write until it settles", async () => {
    seedDrafts([comment("c1", "chunk-a", "draft")]);
    const reads = makeSessionReadDriver();
    let finishPost: (result: PostCommentResult) => void = noop;
    const postComment = vi.fn(
      (_draftId: string) =>
        new Promise<PostCommentResult>((resolve) => {
          finishPost = resolve;
        }),
    );
    const markReady = vi.fn(() =>
      Promise.resolve<MarkReadyResult>({ kind: "ready" }),
    );
    await renderBriefView(
      { markReady, postComment },
      flaglessBrief,
      false,
      reads.source,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    fireEvent.click(
      await screen.findByRole("checkbox", { name: /post my 1 draft comment/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Mark ready anyway" }));
    await waitFor(() => expect(postComment).toHaveBeenCalledTimes(1));

    expect(reads.hasPendingWrite()).toBe(true);
    act(() => {
      finishPost({ kind: "posted", commentId: 1 });
    });
    await waitFor(() => expect(reads.hasPendingWrite()).toBe(false));
  });

  it("failure: toast through the live region, CTA re-enabled", async () => {
    const markReady = vi.fn(() =>
      Promise.resolve<MarkReadyResult>({ kind: "upstream" }),
    );
    await renderBriefView({ markReady }, flaglessBrief);
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    await waitFor(() =>
      expect(
        screen.getByText(appI18n.t("pulls.markReady.upstream")),
      ).toBeTruthy(),
    );
    // Stay in-state: the chip is still up and the CTA is re-enabled (the CTA
    // is never hard-disabled, aria-disabled is the pending signal).
    expect(
      within(screen.getByRole("banner")).getByText(CHIP_COPY),
    ).toBeTruthy();
    const cta = screen.getByRole("button", { name: "Mark ready for review" });
    expect(cta.getAttribute("aria-disabled")).toBe("false");
  });

  it("mark-ready gate: pending mutation → the CTA does NOT reopen the gate", async () => {
    // A mutation that never settles: pending holds while we click again.
    const markReady = vi.fn(() => new Promise<MarkReadyResult>(() => {}));
    await renderBriefView({ markReady });
    // Through the gate once: flags exist, so the CTA opens the modal and
    // "Mark ready anyway" starts the mutation.
    fireEvent.click(markReadyCta());
    fireEvent.click(screen.getByRole("button", { name: "Mark ready anyway" }));
    expect(markReady).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(markReadyCta().getAttribute("aria-disabled")).toBe("true"),
    );

    // The CTA is aria-disabled (not hard disabled), so this click lands in
    // requestMarkReady, it must not reopen the gate over the in-flight
    // mutation (whose "Mark ready anyway" would silently no-op).
    fireEvent.click(markReadyCta());
    expect(overlayState("Before marking ready")).toBe("closed");
    expect(markReady).toHaveBeenCalledTimes(1);
  });

  it("mark-ready gate: the jump link closes it on the first draft chunk", async () => {
    // Seed the persisted session for THIS briefId: two drafts + one already
    // posted, only the drafts may count.
    seedDrafts([
      comment("c1", "chunk-b", "draft"),
      comment("c2", "chunk-a", "draft"),
      comment("c3", "chunk-a", "submitted"),
    ]);
    await renderBriefView({ markReady: vi.fn() });
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    // 2, not 3: the submitted comment is already on GitHub.
    expect(
      await screen.findByText("You have 2 unposted draft comments."),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: /jump to your drafts/i }),
    );
    // The gate closes and the FIRST draft's chunk becomes the active one.
    expect(overlayState("Before marking ready")).toBe("closed");
    await waitFor(() =>
      expect(
        document.getElementById("chunk-b")?.hasAttribute("data-current"),
      ).toBe(true),
    );
  });

  it("batch with one failure midway: posts stop and mark-ready is skipped", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    seedDrafts([
      comment("c1", "chunk-a", "draft"),
      comment("c2", "chunk-b", "draft"),
      comment("c3", "chunk-a", "draft"),
    ]);
    const markReady = vi.fn(() =>
      Promise.resolve<MarkReadyResult>({ kind: "ready" }),
    );
    let call = 0;
    const postComment = vi.fn((_draftId: string) => {
      call += 1;
      // The second post fails, the batch must stop before the third.
      return Promise.resolve<PostCommentResult>(
        call === 2 ? { kind: "upstream" } : { kind: "posted", commentId: call },
      );
    });
    await renderBriefView({ markReady, postComment });
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    expect(
      await screen.findByText("You have 3 unposted draft comments."),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("checkbox", { name: /post my 3 draft comments/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Mark ready anyway" }));

    // Honest counts, indeterminate for the one that failed (upstream is an
    // around-the-write failure), PR not marked ready.
    const summary = markReadyBatchFailureCopy(appI18n.t, 1, 3, "indeterminate");
    expect(await screen.findByText(summary)).toBeTruthy();
    // The summary must be the SETTLED live-region message, not a transient
    // 30ms window, flush the failed post's drain and every pending
    // clear-then-set announce tick, then assert the summary still stands and
    // the per-comment upstream copy never took the region over.
    await act(() => vi.advanceTimersByTimeAsync(ANNOUNCE_TICKS_MS));
    expect(screen.getByText(summary)).toBeTruthy();
    expect(
      screen.queryByText(appI18n.t(POST_COMMENT_COPY_KEYS.UPSTREAM)),
    ).toBeNull();
    // Stopped at the failure: the third draft was never attempted…
    expect(postComment).toHaveBeenCalledTimes(2);
    // …and mark-ready never ran.
    expect(markReady).toHaveBeenCalledTimes(0);
    // The gate closed on the failure.
    expect(overlayState("Before marking ready")).toBe("closed");
  });

  it("batch with a guard-blocked draft states the deterministic summary", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // A guard-path rejection (over-cap body, the deterministic-400 mirror)
    // inside a batch must not announce its blocked reason before the summary;
    // the summary carries the stop-cause.
    seedDrafts([
      comment("c1", "chunk-a", "draft"),
      { ...comment("c2", "chunk-b", "draft"), body: "x".repeat(65_537) },
    ]);
    const markReady = vi.fn(() =>
      Promise.resolve<MarkReadyResult>({ kind: "ready" }),
    );
    const postComment = vi.fn((_draftId: string) =>
      Promise.resolve<PostCommentResult>({ kind: "posted", commentId: 1 }),
    );
    await renderBriefView({ markReady, postComment });
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    expect(
      await screen.findByText("You have 2 unposted draft comments."),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("checkbox", { name: /post my 2 draft comments/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Mark ready anyway" }));

    // The guard rejected pre-network: only the first draft was sent, the
    // deterministic summary is announced…
    expect(
      await screen.findByText(
        markReadyBatchFailureCopy(appI18n.t, 1, 2, "rejected"),
      ),
    ).toBeTruthy();
    expect(postComment).toHaveBeenCalledTimes(1);
    expect(markReady).toHaveBeenCalledTimes(0);
    // …and the per-comment blocked reason never injected noise into the live
    // region (the thread still shows it inline next to its disabled Post,
    // that adjacency is unchanged): after the drain + announce ticks settle,
    // the toast reads exactly the summary.
    await act(() => vi.advanceTimersByTimeAsync(ANNOUNCE_TICKS_MS));
    const toast = screen
      .getByText(markReadyBatchFailureCopy(appI18n.t, 1, 2, "rejected"))
      .closest('[data-state="visible"]');
    expect(toast).not.toBeNull();
    expect(toast?.textContent).toBe(
      markReadyBatchFailureCopy(appI18n.t, 1, 2, "rejected"),
    );
  });

  it("batch failure rescues focus onto the terminal-slot CTA", async () => {
    // The failure branch closes the gate while the modal holds focus (the
    // confirm CTA), the box goes inert and focus drops with NEITHER sibling
    // rescue firing (state didn't exit, head didn't advance).
    seedDrafts([
      comment("c1", "chunk-a", "draft"),
      comment("c2", "chunk-b", "draft"),
    ]);
    const markReady = vi.fn(() =>
      Promise.resolve<MarkReadyResult>({ kind: "ready" }),
    );
    const postComment = vi.fn((_draftId: string) =>
      Promise.resolve<PostCommentResult>({ kind: "upstream" }),
    );
    await renderBriefView({ markReady, postComment });
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    expect(
      await screen.findByText("You have 2 unposted draft comments."),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("checkbox", { name: /post my 2 draft comments/i }),
    );
    const confirm = screen.getByRole("button", { name: "Mark ready anyway" });
    confirm.focus();
    fireEvent.click(confirm);

    // The batch fails on the first post; the gate closes…
    expect(
      await screen.findByText(
        markReadyBatchFailureCopy(appI18n.t, 0, 2, "indeterminate"),
      ),
    ).toBeTruthy();
    expect(overlayState("Before marking ready")).toBe("closed");
    // …and focus lands on the terminal-slot CTA, never silently on <body>.
    await waitFor(() => expect(document.activeElement).toBe(markReadyCta()));
  });

  it("batch unchecked marks ready without posting anything", async () => {
    seedDrafts([
      comment("c1", "chunk-a", "draft"),
      comment("c2", "chunk-b", "draft"),
    ]);
    const markReady = vi.fn(() =>
      Promise.resolve<MarkReadyResult>({ kind: "ready" }),
    );
    const postComment = vi.fn((_draftId: string) =>
      Promise.resolve<PostCommentResult>({ kind: "posted", commentId: 1 }),
    );
    await renderBriefView({ markReady, postComment });
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    expect(
      await screen.findByText("You have 2 unposted draft comments."),
    ).toBeTruthy();
    // Leave the checkbox unchecked, confirm posts nothing.
    fireEvent.click(screen.getByRole("button", { name: "Mark ready anyway" }));
    await waitFor(() => expect(markReady).toHaveBeenCalledTimes(1));
    expect(postComment).toHaveBeenCalledTimes(0);
  });

  it("a plan with no action keeps the chip, reads disabled, mounts no gate", async () => {
    // A plan with no `markReady`, the route withholds the action while a
    // historical revision is in view. The PR is still the viewer's draft, so
    // the state label stays.
    await renderBriefView({});
    expect(
      within(screen.getByRole("banner")).getByText(CHIP_COPY),
    ).toBeTruthy();
    const cta = markReadyCta();
    expect(cta.getAttribute("aria-disabled")).toBe("true");
    // Flags exist on this Brief, but the gate is not the viewed revision's
    // to show, nothing gate-shaped in the DOM, and the click explains.
    expect(screen.queryByText("Before marking ready")).toBeNull();
    fireEvent.click(cta);
    expect(
      await screen.findByText(/switch to the latest revision to mark/i),
    ).toBeTruthy();
    expect(screen.queryByText("Before marking ready")).toBeNull();
  });

  it("head advancing under an open gate unmounts it and rescues focus", async () => {
    const { rerenderWith } = await renderBriefView({ markReady: vi.fn() });
    fireEvent.click(markReadyCta());
    expect(overlayState("Before marking ready")).toBe("open");

    // The author pushes mid-gate: the poll advances meta.headSha, the route
    // keeps the plan (still the viewer's draft) but withholds the action,
    // no remount, the span keys the mount.
    rerenderWith({});
    expect(screen.queryByText("Before marking ready")).toBeNull();
    // The focus the unmounting modal held is rescued onto the slot CTA…
    expect(document.activeElement).toBe(markReadyCta());
    // …the live region explains the vanished check…
    await waitFor(() =>
      expect(screen.getByText(/newer commits/i)).toBeTruthy(),
    );
    // …and page shortcuts are not stuck disabled.
    fireEvent.keyDown(window, { key: "?" });
    expect(overlayState("Keyboard shortcuts")).toBe("open");
  });

  it("ready elsewhere under an open gate unmounts it without resurrection", async () => {
    const { rerenderWith } = await renderBriefView({ markReady: vi.fn() });
    fireEvent.click(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    expect(overlayState("Before marking ready")).toBe("open");

    // The PR is marked ready on GitHub while the gate is open: the refreshed
    // PrView ends the own-draft state and the gate goes with it.
    rerenderWith(undefined);
    expect(screen.queryByText("Before marking ready")).toBeNull();
    // The focus the unmounting modal held lands on the terminal slot (which
    // now holds Submit), never silently on <body>…
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Submit" }),
    );
    // …and the live region explains why the modal vanished.
    await waitFor(() =>
      expect(screen.getByText(/now ready for review/i)).toBeTruthy(),
    );
    // The open flag was RESET, not merely unmounted: page shortcuts are not
    // stuck disabled.
    fireEvent.keyDown(window, { key: "?" });
    expect(overlayState("Keyboard shortcuts")).toBe("open");
    fireEvent.keyDown(window, { key: "Escape" });

    // Converting back to draft later must not resurrect the gate.
    rerenderWith({ markReady: vi.fn() });
    expect(overlayState("Before marking ready")).toBe("closed");
  });

  it("head advancing during the last post never marks ready", async () => {
    seedDrafts([
      comment("c1", "chunk-a", "draft"),
      comment("c2", "chunk-b", "draft"),
    ]);
    const markReady = vi.fn(() =>
      Promise.resolve<MarkReadyResult>({ kind: "ready" }),
    );
    const posts = holdPosts();
    const { rerenderWith } = await renderBriefView({
      markReady,
      postComment: posts.postComment,
    });
    await startBatch(2);
    await posts.settleNext({ kind: "posted", commentId: 1 });
    await waitFor(() => expect(posts.postComment).toHaveBeenCalledTimes(2));

    rerenderWith({});
    await posts.settleNext({ kind: "posted", commentId: 2 });

    await waitFor(() =>
      expect(screen.getByText(/posted 2 of 2/i)).toBeTruthy(),
    );
    expect(markReady).toHaveBeenCalledTimes(0);
  });

  it("ready elsewhere mid-batch stops the remaining posts", async () => {
    seedDrafts([
      comment("c1", "chunk-a", "draft"),
      comment("c2", "chunk-b", "draft"),
      comment("c3", "chunk-a", "draft"),
    ]);
    const markReady = vi.fn(() =>
      Promise.resolve<MarkReadyResult>({ kind: "ready" }),
    );
    const posts = holdPosts();
    const { rerenderWith } = await renderBriefView({
      markReady,
      postComment: posts.postComment,
    });
    await startBatch(3);

    rerenderWith(undefined);
    await posts.settleNext({ kind: "posted", commentId: 1 });

    await waitFor(() =>
      expect(screen.getByText(/posted 1 of 3/i)).toBeTruthy(),
    );
    expect(posts.postComment).toHaveBeenCalledTimes(1);
    expect(markReady).toHaveBeenCalledTimes(0);
    expect(screen.queryByText(/was not marked ready/i)).toBeNull();
  });

  it("a revision switch mid-batch never marks the pull request ready", async () => {
    seedDrafts([
      comment("c1", "chunk-a", "draft"),
      comment("c2", "chunk-b", "draft"),
    ]);
    const markReady = vi.fn(() =>
      Promise.resolve<MarkReadyResult>({ kind: "ready" }),
    );
    const posts = holdPosts();
    const { switchBriefWith } = await renderBriefView({
      markReady,
      postComment: posts.postComment,
    });
    await startBatch(2);

    switchBriefWith("brief-earlier-revision", {});
    await posts.settleNext({ kind: "posted", commentId: 1 });

    await waitFor(() =>
      expect(screen.getByText(/posted 1 of 2/i)).toBeTruthy(),
    );
    expect(posts.postComment).toHaveBeenCalledTimes(1);
    expect(markReady).toHaveBeenCalledTimes(0);
  });

  it("unmounting mid-batch never marks the pull request ready", async () => {
    seedDrafts([
      comment("c1", "chunk-a", "draft"),
      comment("c2", "chunk-b", "draft"),
    ]);
    const markReady = vi.fn(() =>
      Promise.resolve<MarkReadyResult>({ kind: "ready" }),
    );
    const posts = holdPosts();
    await renderBriefView({ markReady, postComment: posts.postComment });
    await startBatch(2);
    await posts.settleNext({ kind: "posted", commentId: 1 });
    await waitFor(() => expect(posts.postComment).toHaveBeenCalledTimes(2));

    cleanup();
    await posts.settleNext({ kind: "posted", commentId: 2 });

    expect(markReady).toHaveBeenCalledTimes(0);
  });

  it("a stopped batch announces how many drafts it posted", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    seedDrafts([
      comment("c1", "chunk-a", "draft"),
      comment("c2", "chunk-b", "draft"),
      comment("c3", "chunk-a", "draft"),
    ]);
    const posts = holdPosts();
    const { rerenderWith } = await renderBriefView({
      markReady: vi.fn(),
      postComment: posts.postComment,
    });
    await startBatch(3);
    await posts.settleNext({ kind: "posted", commentId: 1 });
    await waitFor(() => expect(posts.postComment).toHaveBeenCalledTimes(2));

    rerenderWith({});
    await posts.settleNext({ kind: "posted", commentId: 2 });
    await act(() => vi.advanceTimersByTimeAsync(ANNOUNCE_TICKS_MS));

    const stopCopy =
      "This pull request has newer commits. Switch to the latest revision" +
      " to mark it ready for review. Posted 2 of 3. The pull request was" +
      " not marked ready.";
    const toast = screen.getByText(stopCopy).closest('[data-state="visible"]');
    expect(toast?.textContent).toBe(stopCopy);
    expect(posts.postComment).toHaveBeenCalledTimes(2);
  });

  it("vanishes the affordances when draft flips under a live session", async () => {
    const { rerenderWith } = await renderBriefView({ markReady: vi.fn() });
    expect(
      within(screen.getByRole("banner")).getByText(CHIP_COPY),
    ).toBeTruthy();
    // The refreshed PrView (draft=false) turns the plan undefined, the same
    // view swaps to reviewer affordances without remounting anything else.
    rerenderWith(undefined);
    expect(screen.queryByText(CHIP_COPY)).toBeNull();
    expect(screen.getByRole("button", { name: "Submit" })).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Mark ready for review" }),
    ).toBeNull();
  });

  it("rescues focus from an unmounting overlay onto the CTA and announces", async () => {
    const { rerenderWith } = await renderBriefView(undefined);
    // Open the submit modal: the Modal claims focus on open.
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(document.activeElement === document.body).toBe(false);

    // The PR converts to draft on GitHub while focus lives in the overlay:
    // the overlay unmounts (no blur fires), focus must land on the
    // terminal-slot CTA instead of dropping to <body> silently…
    rerenderWith({ markReady: vi.fn() });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Mark ready for review" }),
    );
    // …and the live region explains why the screen just changed.
    await waitFor(() =>
      expect(screen.getByText(/converted to a draft/i)).toBeTruthy(),
    );
  });

  it("flipping into own-draft under an open overlay clears the state", async () => {
    const { rerenderWith } = await renderBriefView(undefined);
    // Open the submit modal on the reviewer view (Submit CTA), the fixture
    // has open flags, so it lands on the advisory view.
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(overlayState("Before you submit")).toBe("open");

    // The PR converts to draft on GitHub under the open overlay.
    rerenderWith({ markReady: vi.fn() });
    expect(screen.queryByText("Before you submit")).toBeNull();
    // The open flag was RESET, not merely unmounted: page shortcuts are not
    // stuck disabled, "?" opens the shortcuts modal.
    fireEvent.keyDown(window, { key: "?" });
    expect(overlayState("Keyboard shortcuts")).toBe("open");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(overlayState("Keyboard shortcuts")).toBe("closed");

    // Marked ready again: the submit modal must not resurrect (the remounted
    // modal lazy-inits closed on the verdict view, so no advisory text).
    rerenderWith(undefined);
    expect(screen.queryByText("Before you submit")).toBeNull();
  });

  it("one in-flight post per draft, a second click fires nothing", async () => {
    // The replacement for the per-tab in-flight registry: a disabled button,
    // not a protocol.
    seedDrafts([comment("c1", "chunk-a", "draft")]);
    let settle: (result: PostCommentResult) => void = noop;
    const postComment = vi.fn(
      (_draftId: string) =>
        new Promise<PostCommentResult>((resolve) => {
          settle = resolve;
        }),
    );
    await renderBriefView({ markReady: vi.fn(), postComment });
    const post = (
      await screen.findAllByRole("button", { name: /^post$/i })
    )[0]!;

    fireEvent.click(post);
    await waitFor(() =>
      expect(post.getAttribute("aria-disabled")).toBe("true"),
    );
    // Focusable and self-explaining: the reason rides aria-describedby.
    const reasonId = post.getAttribute("aria-describedby");
    expect(reasonId).toBeTruthy();
    expect(document.getElementById(reasonId!)?.textContent).toBe(
      appI18n.t("review.comment.postingReason"),
    );

    // The second click reaches nothing while the first is in flight.
    fireEvent.click(post);
    expect(postComment).toHaveBeenCalledTimes(1);

    await act(async () => {
      settle({ kind: "posted", commentId: 1 });
      await Promise.resolve();
    });
    // Settled: the comment is server-owned now, so Post is gone entirely.
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^post$/i })).toBeNull(),
    );
  });

  it("a failed post releases the gate: the draft stays and Post works again", async () => {
    // The gate must release on EVERY settle, not just success, a leak here
    // reads as "Posting…" forever and blocks submit for the rest of the
    // session.
    seedDrafts([comment("c1", "chunk-a", "draft")]);
    let settle: (result: PostCommentResult) => void = noop;
    const postComment = vi.fn(
      (_draftId: string) =>
        new Promise<PostCommentResult>((resolve) => {
          settle = resolve;
        }),
    );
    await renderBriefView({ markReady: vi.fn(), postComment });
    const post = (
      await screen.findAllByRole("button", { name: /^post$/i })
    )[0]!;
    fireEvent.click(post);
    await waitFor(() =>
      expect(post.getAttribute("aria-disabled")).toBe("true"),
    );

    await act(async () => {
      settle({ kind: "upstream" });
      await Promise.resolve();
    });

    // Indeterminate copy through the live region, draft kept, gate released.
    expect(
      await screen.findByText(appI18n.t(POST_COMMENT_COPY_KEYS.UPSTREAM)),
    ).toBeTruthy();
    await waitFor(() =>
      expect(post.getAttribute("aria-disabled")).not.toBe("true"),
    );
    fireEvent.click(post);
    expect(postComment).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a thrown", () => Promise.reject(new Error("boom"))],
    [
      "an indeterminate",
      () => Promise.resolve<PostCommentResult>({ kind: "indeterminate" }),
    ],
  ])(
    "%s post says it may have posted and keeps the draft",
    async (_label, send) => {
      seedDrafts([comment("c1", "chunk-a", "draft")]);
      const postComment = vi.fn((_draftId: string) => send());
      await renderBriefView({ markReady: vi.fn(), postComment });
      const post = (
        await screen.findAllByRole("button", { name: /^post$/i })
      )[0]!;

      fireEvent.click(post);

      expect(
        await screen.findByText(appI18n.t(POST_COMMENT_COPY_KEYS.FAILED)),
      ).toBeTruthy();
      await waitFor(() =>
        expect(post.getAttribute("aria-disabled")).not.toBe("true"),
      );
    },
  );

  it("a permission refusal says so, never the may-have-posted copy", async () => {
    seedDrafts([comment("c1", "chunk-a", "draft")]);
    const postComment = vi.fn((_draftId: string) =>
      Promise.resolve<PostCommentResult>({ kind: "github-permission" }),
    );
    await renderBriefView({ markReady: vi.fn(), postComment });
    const post = (
      await screen.findAllByRole("button", { name: /^post$/i })
    )[0]!;

    fireEvent.click(post);

    expect(
      await screen.findByText(
        appI18n.t(POST_COMMENT_COPY_KEYS.GITHUB_PERMISSION),
      ),
    ).toBeTruthy();
    expect(
      screen.queryByText(appI18n.t(POST_COMMENT_COPY_KEYS.UPSTREAM)),
    ).toBeNull();
    await waitFor(() =>
      expect(post.getAttribute("aria-disabled")).not.toBe("true"),
    );
  });
});

describe("own-draft focus rescue on a phone", () => {
  afterEach(resetMediaQueries);

  function readPhoneControls(): HTMLElement {
    return within(screen.getByTestId("phone-bar")).getByRole("button", {
      name: "Brief controls",
    });
  }

  function openGateFromControls(): void {
    fireEvent.click(readPhoneControls());
    const sheet = screen.getByRole("dialog", { name: "Brief controls" });
    fireEvent.click(
      within(sheet).getByRole("button", { name: "Mark ready for review" }),
    );
  }

  it("lands on Brief controls when the PR goes ready under the gate", async () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    const { rerenderWith } = await renderBriefView({ markReady: vi.fn() });
    openGateFromControls();
    expect(overlayState("Before marking ready")).toBe("open");

    rerenderWith(undefined);

    expect(document.activeElement).toBe(readPhoneControls());
  });

  it("lands on Brief controls after a failed batch", async () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    seedDrafts([
      comment("c1", "chunk-a", "draft"),
      comment("c2", "chunk-b", "draft"),
    ]);
    const postComment = vi.fn((_draftId: string) =>
      Promise.resolve<PostCommentResult>({ kind: "upstream" }),
    );
    await renderBriefView({ markReady: vi.fn(), postComment });
    openGateFromControls();
    fireEvent.click(
      await screen.findByRole("checkbox", {
        name: /post my 2 draft comments/i,
      }),
    );
    const confirm = screen.getByRole("button", { name: "Mark ready anyway" });
    confirm.focus();
    fireEvent.click(confirm);

    expect(
      await screen.findByText(
        markReadyBatchFailureCopy(appI18n.t, 0, 2, "indeterminate"),
      ),
    ).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(readPhoneControls()),
    );
  });

  it("lands on Brief controls when the head moves under the gate", async () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    const { rerenderWith } = await renderBriefView({ markReady: vi.fn() });
    openGateFromControls();
    expect(overlayState("Before marking ready")).toBe("open");

    rerenderWith({});

    expect(screen.queryByText("Before marking ready")).toBeNull();
    expect(document.activeElement).toBe(readPhoneControls());
  });

  it("lands on Brief controls when own-draft closes an open overlay", async () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    const { rerenderWith } = await renderBriefView(undefined);
    fireEvent.click(readPhoneControls());
    const sheet = screen.getByRole("dialog", { name: "Brief controls" });
    fireEvent.click(within(sheet).getByRole("button", { name: /^Submit/ }));
    expect(overlayState("Before you submit")).toBe("open");

    rerenderWith({ markReady: vi.fn() });

    expect(document.activeElement).toBe(readPhoneControls());
  });
});
