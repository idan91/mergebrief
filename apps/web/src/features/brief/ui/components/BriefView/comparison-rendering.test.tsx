import { createEvidenceSpanReader } from "./RevisionExplanation/SupportingCode/utils";
import { REVISION_HEADING_SELECTOR } from "@web/utils/review-return";
import { projectRevision } from "../../../model/comparison/revision-explanation";
import { FileRowsProvider } from "../../../model/file-rows/useFileRows";
import { createFileRowsCache } from "../../../model/file-rows/cache";
// @vitest-environment jsdom
import type { RevisionNarrative, RevisionEffect } from "brief-core/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { appI18n } from "../../../../../i18n/I18nProvider";
import {
  createReviewFlowStore,
  ReviewFlowProvider,
  ReviewSessionProvider,
} from "@web/features/review/session";

import {
  buildChunkComparisonView,
  type ComparisonSource,
} from "../../../model/comparison/runs";
import type { ComparisonQuery } from "../../../model/comparison/comparison-query";
import type { Brief, BriefChunk, ComparisonMarks } from "../../../model/types";
import { buildBriefViewModel } from "../../../model/utils/view-model";
import { RevisionExplanation } from "./RevisionExplanation";
import { ChangesOnlyView } from "./ChangesOnlyView";
import { ComparisonCallout } from "./DiffTable/ComparisonCallout";
import { ReviewPostureProvider } from "../../hooks/useReviewPosture";
import { makeReviewPosture } from "../../utils/review-posture";

const PR = {
  repo: "acme/widgets",
  number: 7,
  title: "t",
  url: "https://example.com/pr/7",
  sha: "head1234",
  description: "",
};

const chunkA: BriefChunk = {
  id: "chunk-a",
  changeGroupId: "g1",
  file: "src/a.ts",
  concern: "implementation",
  role: "core",
  loc: { added: 1, deleted: 0 },
  addedRanges: [{ start: 11, end: 11 }],
  removedRanges: [],
  riskSurface: [],
  summary: "Core chunk.",
  diff: [
    { kind: "hunk", content: "@@ -10,1 +10,2 @@" },
    { kind: "ctx", content: "const a = 1;", oldLine: 10, newLine: 10 },
    { kind: "add", content: "validate(a);", newLine: 11 },
  ],
};

const fullBrief: Brief = {
  artifactKind: "brief",
  pr: PR,
  summary: "Full brief summary.",
  index: 3,
  changeGroups: [
    {
      id: "g1",
      title: "Tighten validation",
      summary: "Adds a validation guard.",
      dominantCategory: "bugfix",
      secondaryCategories: [],
      uncertain: false,
      uncertainBetween: [],
    },
  ],
  chunks: [chunkA],
  concernView: [],
};

const previousBriefMarks: ComparisonMarks = {
  baselineSha: "prev1234",
  headSha: "head1234",
  baselineLabel: "previous-brief",
  baselineIndex: 2,
  files: [
    {
      file: "src/a.ts",
      addedRanges: [{ start: 11, end: 11 }],
      removedRanges: [],
    },
  ],
};

const checkpointMarks: ComparisonMarks = {
  baselineSha: "chk1234",
  headSha: "head1234",
  baselineLabel: "checkpoint",
  baselineIndex: 1,
  files: [
    {
      file: "src/a.ts",
      addedRanges: [{ start: 11, end: 11 }],
      removedRanges: [],
    },
  ],
};

const narrative: RevisionNarrative = {
  artifactKind: "revisionNarrative",
  pr: PR,
  prevHeadSha: "prev1234",
  headSha: "head1234",
  prevIndex: 2,
  headIndex: 3,
  generation: { provider: "anthropic", model: "m", effort: null },
  overview: "This revision adds a validation guard.",
  chunks: [
    {
      id: "rc1",
      briefChangeGroupId: "g1",
      file: "src/a.ts",
      addedRanges: [{ start: 11, end: 11 }],
      removedRanges: [],
      summary: "Adds the validate(a) guard on the shared path.",
    },
  ],
};

const delta: Brief = {
  artifactKind: "delta",
  pr: PR,
  summary: "Delta since your checkpoint.",
  baselineSha: "chk1234",
  headSha: "head1234",
  changeGroups: [
    {
      id: "dg1",
      title: "Guarded shared path",
      summary: "Adds validation since you last looked.",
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
      loc: { added: 1, deleted: 0 },
      addedRanges: [{ start: 11, end: 11 }],
      removedRanges: [],
      riskSurface: [],
      summary: "Delta chunk: adds the guard.",
      diff: [{ kind: "add", content: "validate(a);", newLine: 11 }],
    },
  ],
  concernView: [],
};

describe("Full Brief comparison overlay", () => {
  it("Previous Brief uses previous-brief marks, Revision narrative callouts", () => {
    // Highlights are mechanical, derived from the previous-brief marks only.
    const view = buildChunkComparisonView(chunkA, previousBriefMarks);
    const run = view.runs[0];
    expect(run).toBeDefined();
    expect(run?.kind).toBe("added");

    // The prominent text comes from the Revision narrative chunk; the owning
    // change-group renders as a de-emphasized "In:" origin line under it.
    const source: ComparisonSource = {
      kind: "previous-brief",
      brief: fullBrief,
      narrative,
    };
    render(
      <ComparisonCallout
        anchor={document.body}
        onClose={() => {}}
        run={run!}
        chunk={chunkA}
        source={source}
        skipReason={null}
      />,
    );
    expect(screen.getByText("New this revision")).toBeTruthy();
    expect(screen.getByText("In: Tighten validation")).toBeTruthy();
    const title = screen.getByText(
      "Adds the validate(a) guard on the shared path.",
    );
    expect(title.hasAttribute("data-clamp")).toBe(false);
    expect(screen.getByText("a.ts")).toBeTruthy();
    expect(screen.getByText("Tighten validation")).toBeTruthy();
  });

  it.each([
    ["span too large", "This revision was too large to summarize."],
    ["disabled by config", "Revision summaries are turned off."],
    [null, "No summary is available for this change."],
  ] as const)(
    "explains a missing summary without repeating the line for %s",
    (skipReason, message) => {
      const run = buildChunkComparisonView(chunkA, previousBriefMarks).runs[0]!;
      render(
        <ComparisonCallout
          anchor={document.body}
          onClose={() => {}}
          run={run}
          target={{
            run,
            line: chunkA.diff![2]!,
            location: "New line 11",
            placement: undefined,
          }}
          chunk={chunkA}
          source={{ kind: "previous-brief", brief: fullBrief, narrative: null }}
          skipReason={skipReason}
        />,
      );
      const tip = screen.getByRole("tooltip");
      expect(tip.hasAttribute("data-compact")).toBe(true);
      expect(tip.textContent).toContain("New this revision");
      expect(tip.textContent).toContain(message);
      expect(tip.textContent).not.toContain("validate(a);");
      expect(tip.querySelector("code")).toBeNull();
    },
  );

  it("explains an oversized comparison since the last review", () => {
    const run = buildChunkComparisonView(chunkA, checkpointMarks).runs[0]!;
    render(
      <ComparisonCallout
        anchor={document.body}
        onClose={() => {}}
        run={run}
        chunk={chunkA}
        source={{ kind: "last-review", delta: null, deltaSkipped: true }}
        skipReason={null}
      />,
    );
    expect(
      screen.getByText(
        "The change since your last review was too large to summarize.",
      ),
    ).toBeTruthy();
  });

  it("shows a note and the chunk's group when the narrative misses the span", () => {
    const view = buildChunkComparisonView(chunkA, previousBriefMarks);
    const run = view.runs[0];
    expect(run).toBeDefined();

    const missing: RevisionNarrative = {
      ...narrative,
      chunks: [
        { ...narrative.chunks[0]!, addedRanges: [{ start: 90, end: 95 }] },
      ],
    };
    render(
      <ComparisonCallout
        anchor={document.body}
        onClose={() => {}}
        run={run!}
        chunk={chunkA}
        source={{
          kind: "previous-brief",
          brief: fullBrief,
          narrative: missing,
        }}
        skipReason={null}
      />,
    );
    // Degraded, not unavailable: chunk summary + owning group + the note.
    expect(screen.getByText("Core chunk.")).toBeTruthy();
    expect(screen.getByText("In: Tighten validation")).toBeTruthy();
    expect(
      screen.getByText("Showing context from the full brief."),
    ).toBeTruthy();
    expect(
      screen.queryByText("No summary is available for this change."),
    ).toBeNull();
  });

  it("Your last review uses checkpoint marks and Delta callouts", () => {
    const view = buildChunkComparisonView(chunkA, checkpointMarks);
    const run = view.runs[0];
    expect(run).toBeDefined();

    const withCode = {
      ...delta.chunks[0]!,
      summary: "Adds the `validate(a)` guard.",
    };
    const source: ComparisonSource = {
      kind: "last-review",
      delta: { ...delta, chunks: [withCode] },
    };
    render(
      <ComparisonCallout
        anchor={document.body}
        onClose={() => {}}
        run={run!}
        chunk={chunkA}
        source={source}
        skipReason={null}
      />,
    );
    expect(screen.getByText("New since your last review")).toBeTruthy();
    expect(screen.getByText("In: Guarded shared path")).toBeTruthy();
    expect(screen.getByText("validate(a)").tagName).toBe("CODE");
  });
});

describe("Changes Only rendering", () => {
  it.each(["previous-brief", "last-review"] as const)(
    "keeps %s pending distinct from a missing account",
    (compare) => {
      render(
        withClient(
          <ChangesOnlyView
            compare={compare}
            brief={fullBrief}
            model={buildBriefViewModel(fullBrief)}
            narrative={null}
            delta={null}
            skipReason={null}
            revisionPending
          />,
        ),
      );
      expect(screen.getByRole("status").textContent).toBe("Loading revision…");
      expect(screen.queryByText(/summary unavailable/i)).toBeNull();
    },
  );

  it("Previous Brief groups narrative chunks under full Brief groups", () => {
    render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={narrative}
          skipReason={null}
          delta={null}
        />,
      ),
    );
    expect(
      screen.getByText("This revision adds a validation guard."),
    ).toBeTruthy();
    // Header is the full Brief group's title/category, not a narrative taxonomy.
    const heading = screen.getByRole("heading", { name: "Tighten validation" });
    expect(heading).toBeTruthy();
    const group = heading.closest("section");
    expect(group?.textContent).toContain(
      "Adds the validate(a) guard on the shared path.",
    );
  });

  it("shows the muted fresh-restart line only on a fresh-restart brief", () => {
    const restarted: Brief = {
      ...fullBrief,
      anchor: { state: "fresh-restart", reason: "model-swap" },
    };
    render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={restarted}
          model={buildBriefViewModel(restarted)}
          narrative={narrative}
          skipReason={null}
          delta={null}
        />,
      ),
    );
    expect(
      screen.getByText("Regenerated from scratch after a model change."),
    ).toBeTruthy();
  });

  it("shows the fresh-restart line even when the narrative is unavailable", () => {
    const restarted: Brief = {
      ...fullBrief,
      anchor: { state: "fresh-restart", reason: "model-swap" },
    };
    render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={restarted}
          model={buildBriefViewModel(restarted)}
          narrative={null}
          skipReason={null}
          delta={null}
        />,
      ),
    );
    expect(
      screen.getByText("Regenerated from scratch after a model change."),
    ).toBeTruthy();
    expect(screen.getByText(/Revision summary unavailable/)).toBeTruthy();
  });

  it("shows the fresh-restart line above the skip-reason empty state too", () => {
    const restarted: Brief = {
      ...fullBrief,
      anchor: { state: "fresh-restart", reason: "model-swap" },
    };
    render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={restarted}
          model={buildBriefViewModel(restarted)}
          narrative={null}
          skipReason="span too large"
          delta={null}
        />,
      ),
    );
    expect(
      screen.getByText("Regenerated from scratch after a model change."),
    ).toBeTruthy();
    expect(screen.getByText(/No revision summary/)).toBeTruthy();
  });

  it("shows the length-guidance line only when the brief stamps violations", () => {
    const verbose: Brief = {
      ...fullBrief,
      lengthViolations: [
        {
          surface: "group-summary",
          field: "group g1 summary",
          actual: 300,
          cap: 250,
        },
      ],
    };
    render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={verbose}
          model={buildBriefViewModel(verbose)}
          narrative={narrative}
          skipReason={null}
          delta={null}
        />,
      ),
    );
    expect(
      screen.getByText(/Some brief text is longer than the length guidance/),
    ).toBeTruthy();
  });

  it("shows the length-guidance line for narrative-only violations", () => {
    const verboseNarrative: RevisionNarrative = {
      ...narrative,
      lengthViolations: [
        {
          surface: "narrative-overview",
          field: "narrative overview",
          actual: 300,
          cap: 250,
        },
      ],
    };
    render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={verboseNarrative}
          skipReason={null}
          delta={null}
        />,
      ),
    );
    expect(
      screen.getByText(/Some brief text is longer than the length guidance/),
    ).toBeTruthy();
  });

  it("shows the length-guidance line on a violating last-review delta", () => {
    const verboseDelta: Brief = {
      ...delta,
      lengthViolations: [
        {
          surface: "group-summary",
          field: "group g1 summary",
          actual: 300,
          cap: 250,
        },
      ],
    };
    render(
      withClient(
        <ChangesOnlyView
          compare="last-review"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={null}
          skipReason={null}
          delta={verboseDelta}
        />,
      ),
    );
    expect(
      screen.getByText(/Some brief text is longer than the length guidance/),
    ).toBeTruthy();
  });

  it("hides the length-guidance line on a clean brief", () => {
    render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={narrative}
          skipReason={null}
          delta={null}
        />,
      ),
    );
    expect(screen.queryByText(/longer than the length guidance/)).toBeNull();
  });

  it("hides the fresh-restart line on anchored and unstamped briefs", () => {
    const anchored: Brief = { ...fullBrief, anchor: { state: "anchored" } };
    const { unmount } = render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={anchored}
          model={buildBriefViewModel(anchored)}
          narrative={narrative}
          skipReason={null}
          delta={null}
        />,
      ),
    );
    expect(screen.queryByText(/^Regenerated/)).toBeNull();
    unmount();
    render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={narrative}
          skipReason={null}
          delta={null}
        />,
      ),
    );
    expect(screen.queryByText(/^Regenerated/)).toBeNull();
  });

  it("keeps narrative generation warnings out of the reading path", () => {
    const warned: RevisionNarrative = {
      ...narrative,
      generationWarnings: ["narrative missed 2 changed spans"],
    };
    render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={warned}
          skipReason={null}
          delta={null}
        />,
      ),
    );
    expect(screen.queryByText("narrative missed 2 changed spans")).toBeNull();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("explains a last-review summary skipped as too large", () => {
    render(
      withClient(
        <ChangesOnlyView
          compare="last-review"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={null}
          skipReason={null}
          delta={null}
          deltaSkipped
        />,
      ),
    );

    const line = screen.getByRole("status");
    expect(line.textContent).toBe(
      "The change since your last review was too large to summarize. Changed lines are highlighted.",
    );
  });

  it("says nothing changed since the last review for an unchanged span", () => {
    render(
      withClient(
        <ChangesOnlyView
          compare="last-review"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={null}
          skipReason={null}
          delta={null}
          deltaUnchanged
          revisionFailure="brief.changes.revisionReadFailed"
        />,
      ),
    );

    expect(screen.getByRole("status").textContent).toBe(
      "No change since your last review. Pushes since then only rebased, merged the base branch in, or rewrote history. The pull request's own changes are the same.",
    );
  });

  it("says nothing changed since the previous brief for an unchanged span", () => {
    render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={null}
          skipReason={null}
          narrativeUnchanged
          revisionPending
          delta={null}
        />,
      ),
    );

    expect(screen.getByRole("status").textContent).toBe(
      "No change since the previous brief. The push only rebased, merged the base branch in, or rewrote history. The pull request's own changes are the same.",
    );
  });

  it("Your last review renders the Delta artifact under Changes Only copy", () => {
    render(
      withClient(
        <ChangesOnlyView
          compare="last-review"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={null}
          skipReason={null}
          delta={delta}
        />,
      ),
    );
    expect(screen.getByText(/Changes since your last review/)).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Guarded shared path" }),
    ).toBeTruthy();
    expect(screen.getByText("Delta chunk: adds the guard.")).toBeTruthy();
    // "Delta" is internal, never a primary visible label.
    expect(screen.queryByText("Delta brief")).toBeNull();
  });
});

const RAW_DIFF = [
  "diff --git a/src/a.ts b/src/a.ts",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -1,1 +1,2 @@",
  " const a = 1;",
  "+validate(a);",
].join("\n");

function rawDiffQuery(base: string): ComparisonQuery<string> {
  return {
    queryKey: ["pr-diff", "424242", 7, base, "head1234"],
    queryFn: async (): Promise<string> => RAW_DIFF,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  };
}

/** Changes Only hosts guest tables, which read the session stores like Full. */
function withClient(
  node: ReactNode,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const flowStore = createReviewFlowStore(
    {
      saveComment: vi.fn(),
      updateComment: vi.fn(),
      deleteComment: vi.fn(),
      toggleComment: vi.fn(),
      reanchorComment: vi.fn(),
    },
    appI18n.t,
  );
  return (
    <QueryClientProvider client={client}>
      <ReviewSessionProvider
        briefId="test-brief"
        model={buildBriefViewModel(fullBrief)}
      >
        <ReviewFlowProvider store={flowStore}>
          <ReviewPostureProvider posture={makeReviewPosture()}>
            {node}
          </ReviewPostureProvider>
        </ReviewFlowProvider>
      </ReviewSessionProvider>
    </QueryClientProvider>
  );
}

describe("Changes Only raw span diff toggle", () => {
  it("offers no toggle when no raw span diff descriptor is supplied", () => {
    render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={narrative}
          skipReason={null}
          delta={null}
        />,
      ),
    );
    expect(screen.queryByRole("button", { name: /raw diff/i })).toBeNull();
  });

  it("offers the toggle when a comparison supplies the descriptor", () => {
    render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={narrative}
          skipReason={null}
          delta={null}
          rawSpanDiff={rawDiffQuery("prev1234")}
        />,
      ),
    );
    expect(screen.getByRole("button", { name: "Raw diff" })).toBeTruthy();
  });

  it("resets the toggle on a comparison switch even when both share the span", async () => {
    // checkpoint == previous head: both descriptors carry an identical
    // queryKey, so the span alone cannot distinguish the views: the comparison is
    // part of the remount key.
    const { rerender } = render(
      withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={narrative}
          skipReason={null}
          delta={null}
          rawSpanDiff={rawDiffQuery("prev1234")}
        />,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Raw diff" }));
    expect(
      screen
        .getByRole("button", { name: "Raw diff" })
        .getAttribute("aria-pressed"),
    ).toBe("true");

    rerender(
      withClient(
        <ChangesOnlyView
          compare="last-review"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={null}
          skipReason={null}
          delta={delta}
          rawSpanDiff={rawDiffQuery("prev1234")}
        />,
      ),
    );
    expect(
      screen
        .getByRole("button", { name: "Raw diff" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });
});

it("leads with the consequence and links each point to its evidence", () => {
  const revised: Brief = {
    ...delta,
    baselineIndex: 2,
    headIndex: 4,
    summary:
      "Brief pages refresh every 30 seconds. The Inbox keeps its own timer.",
    effects: [
      { support: [{ chunkId: "dchunk-a", line: 11, side: "new" }] },
      {
        text: "The client retries failed requests. A 503 keeps the last result.",
        support: [{ chunkId: "dchunk-a", line: 11, side: "new" }],
      },
    ],
  };
  render(
    withClient(
      <ChangesOnlyView
        compare="last-review"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={null}
        skipReason={null}
        delta={revised}
        rawSpanDiff={rawDiffQuery("chk1234")}
      />,
    ),
  );
  expect(screen.getByText("Your last review")).toBeTruthy();
  expect(screen.getByText("Brief 2")).toBeTruthy();
  expect(screen.getByText("Brief 4")).toBeTruthy();
  expect(
    screen.getByRole("heading", {
      level: 2,
      name: "Revision changes",
    }),
  ).toBeTruthy();
  expect(screen.getByText("2", { selector: "span" })).toBeTruthy();
  expect(
    screen.getByRole("heading", {
      level: 3,
      name: "Brief pages refresh every 30 seconds.",
    }),
  ).toBeTruthy();
  expect(screen.getByText("The Inbox keeps its own timer.")).toBeTruthy();
  expect(
    screen.getByRole("heading", {
      level: 3,
      name: "The client retries failed requests.",
    }),
  ).toBeTruthy();
  expect(screen.getByText("A 503 keeps the last result.")).toBeTruthy();
  expect(
    screen.getByRole("button", {
      name: "Snippet",
      description: "The client retries failed requests.",
    }),
  ).toBeTruthy();
});

it("shows one lead and a labelled comparison above the reviewable code", () => {
  const rich: RevisionNarrative = {
    ...narrative,
    effects: [
      {
        support: [
          { chunkId: "rc1", line: 11, side: "new" },
          { chunkId: "rc1", line: 11, side: "old" },
        ],
        rows: [
          {
            condition: "Brief pages",
            before: "10 seconds",
            after: "30 seconds",
          },
          {
            condition: "Expression",
            before: "`defaultMode`",
            after: "defaultMode",
          },
        ],
      },
      {
        text: "The Inbox keeps its timer.",
        support: [{ chunkId: "rc1", line: 11, side: "new" }],
      },
    ],
  };
  render(
    withClient(
      <ChangesOnlyView
        compare="previous-brief"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={rich}
        skipReason={null}
        delta={null}
      />,
    ),
  );
  expect(screen.getByText("Previous brief")).toBeTruthy();
  expect(screen.getByText("Brief 2")).toBeTruthy();
  expect(screen.getByText("Current")).toBeTruthy();
  expect(screen.getByText("Brief 3")).toBeTruthy();
  expect(screen.getAllByText(rich.overview)).toHaveLength(1);
  expect(screen.getByRole("rowheader", { name: "Brief pages" })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Before" })).toBeTruthy();
  expect(screen.getByRole("cell", { name: "30 seconds" })).toBeTruthy();
  expect(screen.getByRole("cell", { name: "`defaultMode`" })).toBeTruthy();
  expect(screen.getByRole("cell", { name: "defaultMode" })).toBeTruthy();
  expect(screen.getByText("The Inbox keeps its timer.")).toBeTruthy();
});

const localDelta: Brief = {
  ...delta,
  effects: [
    {
      support: [{ chunkId: "dchunk-a", side: "new", line: 11 }],
      rows: [
        { condition: "Brief pages", before: "10 seconds", after: "30 seconds" },
      ],
    },
  ],
};

it("keeps a large fallback file available without mounting its table", async () => {
  const patch = RAW_DIFF.replace("+1,2", "+1,1001").replace(
    "+validate(a);",
    Array.from(
      { length: 1000 },
      (_, index) => "+validate(" + index + ");",
    ).join("\n"),
  );
  render(
    withClient(
      <ChangesOnlyView
        compare="previous-brief"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={null}
        skipReason="span too large"
        delta={null}
        rawSpanDiff={{
          ...rawDiffQuery("prev1234"),
          queryFn: async () => patch,
        }}
      />,
    ),
  );
  const summary = await screen.findByText(
    "src/a.ts",
    { selector: "summary" },
    { timeout: 5000 },
  );
  expect(summary.closest("details")?.open).toBe(false);
  expect(screen.queryByRole("table")).toBeNull();
});

it.each(["previous-brief", "last-review"] as const)(
  "keeps cached %s rows while prose loads and respects a closed toggle",
  async (compare) => {
    const client = new QueryClient();
    const fetch = vi.fn(async () => RAW_DIFF);
    const query = { ...rawDiffQuery("prev1234"), queryFn: fetch };
    client.setQueryData(query.queryKey, RAW_DIFF);
    function renderRevision(pending: boolean) {
      return withClient(
        <ChangesOnlyView
          compare={compare}
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={null}
          delta={null}
          revisionPending={pending}
          skipReason={null}
          rawSpanDiff={query}
        />,
        client,
      );
    }
    const { rerender } = render(renderRevision(true));
    expect(
      await screen.findByText("src/a.ts", { selector: "summary" }),
    ).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Raw diff" }));
    rerender(renderRevision(false));
    expect(screen.queryByText("src/a.ts", { selector: "summary" })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  },
);

it("resets snippet navigation when only the explanation changes", () => {
  const client = new QueryClient();
  function renderRevision(selectionKey: string) {
    return withClient(
      <ChangesOnlyView
        compare="last-review"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        selectionKey={selectionKey}
        narrative={null}
        delta={{ ...localDelta, summary: selectionKey }}
        skipReason={null}
      />,
      client,
    );
  }
  const { rerender, container } = render(renderRevision("First explanation"));
  const readKey = () =>
    container
      .querySelector("[data-revision-evidence]")
      ?.getAttribute("data-revision-evidence");
  const getOpener = () => screen.getByRole("button", { name: "Snippet" });
  fireEvent.click(getOpener());
  expect(getOpener().getAttribute("aria-expanded")).toBe("true");
  const prior = readKey();
  expect(prior).toBeTruthy();
  rerender(renderRevision("Second explanation"));
  expect(getOpener().getAttribute("aria-expanded")).toBe("false");
  expect(readKey()).not.toBe(prior);
});

it("keeps return focus while a replacement explanation loads", () => {
  function renderStage(pending: boolean) {
    return withClient(
      <ChangesOnlyView
        compare="previous-brief"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={pending ? null : narrative}
        delta={null}
        skipReason={null}
        revisionPending={pending}
      />,
    );
  }
  const { rerender } = render(renderStage(true));
  const target = screen.getByRole("group", {
    name: "Changes since the previous brief",
  });
  target.focus();
  rerender(renderStage(false));
  expect(document.activeElement).toBe(target);
  expect(screen.getByText(narrative.overview)).toBeTruthy();
});

it("keeps return focus when cached raw rows stay pinned", async () => {
  const client = new QueryClient();
  const query = rawDiffQuery("prev1234");
  client.setQueryData(query.queryKey, RAW_DIFF);
  function renderStage(pending: boolean) {
    return withClient(
      <ChangesOnlyView
        compare="previous-brief"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={pending ? null : narrative}
        delta={null}
        skipReason={null}
        rawSpanDiff={query}
        revisionPending={pending}
      />,
      client,
    );
  }
  const { rerender } = render(renderStage(true));
  const line = await screen.findByText("validate(a);");
  fireEvent.wheel(line);
  const target = screen.getByRole("group", {
    name: "Changes since the previous brief",
  });
  target.focus();
  rerender(renderStage(false));
  expect(line.isConnected).toBe(true);
  expect(document.activeElement).toBe(target);
});

it("distinguishes a failed read from an unavailable summary", () => {
  render(
    withClient(
      <ChangesOnlyView
        compare="last-review"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={null}
        delta={null}
        skipReason={null}
        revisionFailure="brief.changes.revisionReadFailed"
      />,
    ),
  );
  expect(
    screen.getByText("Could not load the revision explanation."),
  ).toBeTruthy();
  expect(screen.queryByText(/summary unavailable/i)).toBeNull();
});

it("waits for the summary before fetching automatic fallback code", () => {
  const fetch = vi.fn(async () => "");
  render(
    withClient(
      <ChangesOnlyView
        compare="previous-brief"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={null}
        skipReason={null}
        delta={null}
        revisionPending
        rawSpanDiff={{ ...rawDiffQuery("prev1234"), queryFn: fetch }}
      />,
    ),
  );
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps Show snippets in sync with the individual revision changes", () => {
  const support = [{ chunkId: "dchunk-a", side: "new" as const, line: 11 }];
  const effects = [{ support }, { support, text: "The client retries." }];
  render(
    withClient(
      <RevisionExplanation
        view={projectRevision("last-review", {
          narrative: null,
          skipReason: null,
          delta: { ...localDelta, effects },
        })}
      />,
    ),
  );
  const toggle = screen.getByRole("switch", { name: "Show snippets" });
  const [first, second] = screen.getAllByRole("button", { name: "Snippet" });
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  const mark = vi.spyOn(performance, "mark");
  fireEvent.click(toggle);
  expect(mark.mock.calls.slice(0, 2).map(([name]) => name)).toEqual([
    "comparison.evidence.open",
    "comparison.evidence.open",
  ]);
  expect(first?.getAttribute("aria-expanded")).toBe("true");
  expect(second?.getAttribute("aria-expanded")).toBe("true");
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  fireEvent.keyDown(first!, { key: "Escape" });
  expect(document.activeElement).toBe(first);
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(second?.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(toggle);
  expect(first?.getAttribute("aria-expanded")).toBe("false");
  expect(second?.getAttribute("aria-expanded")).toBe("false");
  const opens = mark.mock.calls.filter(
    ([name]) => name === "comparison.evidence.open",
  );
  expect(opens).toHaveLength(3);
  mark.mockRestore();
});

it("resets open snippets when a local comparison changes baseline", () => {
  const support = [{ chunkId: "dchunk-a", side: "new" as const, line: 11 }];
  const effects = [{ support }, { support, text: "The client retries." }];
  function renderComparison(baselineSha: string) {
    return withClient(
      <ChangesOnlyView
        compare="last-review"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={null}
        skipReason={null}
        delta={{ ...localDelta, baselineSha, effects }}
      />,
    );
  }
  const { rerender } = render(renderComparison("first123"));
  fireEvent.click(screen.getByRole("switch", { name: "Show snippets" }));
  expect(
    screen.getAllByRole("button", { name: "Snippet", expanded: true }),
  ).toHaveLength(2);
  rerender(renderComparison("other123"));
  expect(
    screen.getAllByRole("button", { name: "Snippet", expanded: false }),
  ).toHaveLength(2);
});

it("distinguishes two consequences supported by the same line", () => {
  const jump = vi.fn();
  const text = "The client keeps the last result.";
  const support = [{ chunkId: "dchunk-a", side: "new" as const, line: 11 }];
  render(
    withClient(
      <ChangesOnlyView
        compare="last-review"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={null}
        skipReason={null}
        delta={{ ...localDelta, effects: [{ support }, { support, text }] }}
        evidenceReview={{ chunks: fullBrief.chunks, open: jump }}
      />,
    ),
  );
  for (const button of screen.getAllByRole("button", {
    name: "Snippet",
  })) {
    fireEvent.click(button);
  }
  const controls = screen.getAllByRole("button", {
    name: "Show in Full brief",
  });
  expect(controls).toHaveLength(2);
  const [first, second] = controls;
  fireEvent.click(second!);
  expect(jump).toHaveBeenCalledWith(expect.anything(), text);
  expect(first?.dataset["changeReturn"]).not.toBe(
    second?.dataset["changeReturn"],
  );
});

it("opens the rendered remainder when no authored chunk owns the line", () => {
  const open = vi.fn();
  render(
    withClient(
      <ChangesOnlyView
        compare="last-review"
        brief={{ ...fullBrief, chunks: [] }}
        model={buildBriefViewModel(fullBrief)}
        narrative={null}
        skipReason={null}
        delta={localDelta}
        evidenceReview={{ chunks: [chunkA], open }}
      />,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Snippet" }));
  fireEvent.click(screen.getByRole("button", { name: "Show in Full brief" }));
  expect(open).toHaveBeenCalledWith(
    expect.objectContaining({ chunkId: chunkA.id }),
    expect.any(String),
  );
});
it("reads supporting code in file order and fills only available gaps", () => {
  const chunk: BriefChunk = {
    ...chunkA,
    addedRanges: [
      { start: 53, end: 53 },
      { start: 78, end: 82 },
    ],
    diff: [
      { kind: "add", content: "return reason;", newLine: 53 },
      { kind: "add", content: "large".repeat(1_000), newLine: 54 },
      { kind: "hunk", content: "@@ -45,0 +78,5 @@" },
      { kind: "add", content: "const candidates = needs;", newLine: 78 },
      {
        kind: "add",
        content: "const excluded = candidates.find(",
        newLine: 79,
      },
      { kind: "add", content: "  isExcluded,", newLine: 80 },
      { kind: "add", content: ");", newLine: 81 },
      { kind: "add", content: "return excluded;", newLine: 82 },
    ],
  };
  const support = [78, 80, 82, 53].map((line) => ({
    chunkId: chunk.id,
    side: "new" as const,
    line,
  }));
  render(
    withClient(
      <RevisionExplanation
        view={projectRevision("last-review", {
          narrative: null,
          skipReason: null,
          delta: { ...delta, chunks: [chunk], effects: [{ support }] },
        })}
        review={{ chunks: [chunk], open: vi.fn() }}
      />,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Snippet" }));
  const snippets = screen.getAllByRole("group", {
    name: /Snippet from src\/a.ts/,
  });
  expect(snippets).toHaveLength(2);
  expect(snippets[0]?.textContent).toContain("return reason;");
  expect(snippets[0]?.textContent).not.toContain("large");
  expect(snippets[1]?.textContent).toContain("src/a.ts · 78–82");
  expect(snippets[1]?.textContent).toContain(
    "const excluded = candidates.find(",
  );
  expect(snippets[1]?.textContent).toContain("  isExcluded,");
  expect(snippets[1]?.textContent).toContain(");");
  expect(
    screen.getAllByRole("button", { name: /Show in Full brief/ }),
  ).toHaveLength(4);
});

it("groups lines in one snippet and keeps each Full brief jump distinct", () => {
  const jump = vi.fn();
  const chunk: BriefChunk = {
    ...chunkA,
    addedRanges: [{ start: 11, end: 12 }],
    diff: [
      { kind: "add", content: "validate(a);", newLine: 11 },
      { kind: "add", content: "save(a);", newLine: 12 },
    ],
  };
  const support = [11, 12].map((line) => ({
    chunkId: chunk.id,
    side: "new" as const,
    line,
  }));
  render(
    withClient(
      <RevisionExplanation
        view={projectRevision("last-review", {
          narrative: null,
          skipReason: null,
          delta: { ...delta, chunks: [chunk], effects: [{ support }] },
        })}
        review={{ chunks: [chunk], open: jump }}
      />,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Snippet" }));
  const snippet = screen.getByRole("group", {
    name: /Snippet from src\/a\.ts/,
  });
  expect(snippet.textContent).toContain("validate(a);");
  expect(snippet.textContent).toContain("save(a);");
  const jumps = screen.getAllByRole("button", { name: /Show in Full brief/ });
  expect(jumps).toHaveLength(2);
  fireEvent.click(jumps[1]!);
  expect(jump).toHaveBeenCalledWith(
    { chunkId: chunk.id, side: "new", startLine: 12, endLine: 12 },
    expect.any(String),
  );
});

it("opens matching Full brief code from local Delta evidence", () => {
  const jump = vi.fn();
  render(
    withClient(
      <ChangesOnlyView
        compare="last-review"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={null}
        skipReason={null}
        delta={localDelta}
        evidenceReview={{ chunks: fullBrief.chunks, open: jump }}
      />,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Snippet" }));
  const open = screen.getByRole("button", {
    name: "Show in Full brief",
    description: /src\/a\.ts:11/,
  });
  fireEvent.click(open);
  expect(document.activeElement).toBe(open);
  expect(jump).toHaveBeenCalledWith(
    { chunkId: chunkA.id, side: "new", startLine: 11, endLine: 11 },
    expect.any(String),
  );
  expect(open.dataset["changeReturn"]).toBeTruthy();
});

it("keeps the Full brief disclosure open when toggling all snippets", () => {
  const support = [{ chunkId: "rc1", side: "new" as const, line: 11 }];
  const effects = [
    { support },
    { support, text: "The Inbox keeps its timer." },
  ];
  render(
    withClient(
      <RevisionExplanation
        collapsed
        view={projectRevision("previous-brief", {
          narrative: { ...narrative, effects },
          delta: null,
          skipReason: null,
        })}
      />,
    ),
  );
  const summary = screen
    .getByText("Changes since the previous brief")
    .closest("summary");
  const disclosure = summary?.closest("details");
  expect(disclosure?.open).toBe(false);
  fireEvent.click(summary!);
  expect(screen.queryByText("Revision changes")).toBeNull();
  const toggle = screen.getByRole("switch", { name: "Show snippets" });
  fireEvent.click(toggle);
  expect(disclosure?.open).toBe(true);
  expect(
    screen.getAllByRole("button", { name: "Snippet", expanded: true }),
  ).toHaveLength(2);
  fireEvent.click(summary!);
  expect(disclosure?.open).toBe(false);
});

it("keeps the Full brief disclosure open for review return", () => {
  const open = vi.fn();
  render(
    withClient(
      <RevisionExplanation
        collapsed
        view={projectRevision("last-review", {
          narrative: null,
          skipReason: null,
          delta: localDelta,
        })}
        review={{ chunks: [chunkA], open }}
      />,
    ),
  );
  const summary = document.querySelector("summary");
  if (!summary) {
    throw new Error("Missing disclosure");
  }
  fireEvent.click(summary);
  fireEvent.click(screen.getByRole("button", { name: "Snippet" }));
  fireEvent.click(screen.getByRole("button", { name: "Show in Full brief" }));
  expect(open).toHaveBeenCalledWith(
    { chunkId: chunkA.id, side: "new", startLine: 11, endLine: 11 },
    expect.any(String),
  );
  expect(summary.closest("details")?.open).toBe(true);
  expect(
    document.activeElement?.getAttribute("data-change-return"),
  ).toBeTruthy();
});

it("stacks labelled values on a phone", () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  try {
    render(
      withClient(
        <RevisionExplanation
          view={projectRevision("last-review", {
            narrative: null,
            skipReason: null,
            delta: localDelta,
          })}
        />,
      ),
    );
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("Before").nextElementSibling?.textContent).toBe(
      "10 seconds",
    );
    expect(screen.getByText("After").nextElementSibling?.textContent).toBe(
      "30 seconds",
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

it("reads removed evidence from the selected span only when opened", async () => {
  const query = rawDiffQuery("prev1234");
  const fetch = vi.fn(async () =>
    RAW_DIFF.replace("+validate(a);", "-old\u200DCheck(a);\u202E"),
  );
  const rich: RevisionNarrative = {
    ...narrative,
    chunks: narrative.chunks.map((chunk) => ({
      ...chunk,
      removedRanges: [{ start: 2, end: 2 }],
    })),
    effects: [{ support: [{ chunkId: "rc1", side: "old", line: 2 }] }],
  };
  render(
    withClient(
      <ChangesOnlyView
        compare="previous-brief"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={rich}
        skipReason={null}
        delta={null}
        rawSpanDiff={{ ...query, queryFn: fetch }}
      />,
    ),
  );
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.queryByText("Revision changes")).toBeNull();
  expect(screen.queryByRole("switch", { name: "Show snippets" })).toBeNull();
  const mark = vi.spyOn(performance, "mark");
  const control = screen.getByRole("button", { name: "Snippet" });
  fireEvent.click(control);
  expect(await screen.findByText("old[U+200D]Check(a);[U+202E]")).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(mark).toHaveBeenCalledWith("comparison.evidence.open", {
    detail: { related: false },
  });
  expect(mark).toHaveBeenCalledWith("comparison.evidence.ready", {
    detail: { complete: true },
  });
  mark.mockRestore();
  fireEvent.keyDown(control, {
    key: "Escape",
  });
  expect(document.activeElement).toBe(control);
  expect(control.getAttribute("aria-expanded")).toBe("false");
});

it("opens available span rows immediately when the summary is missing", async () => {
  render(
    withClient(
      <ChangesOnlyView
        compare="previous-brief"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={null}
        skipReason={null}
        delta={null}
        rawSpanDiff={rawDiffQuery("prev1234")}
      />,
    ),
  );
  expect(screen.getByText(/Revision summary unavailable/)).toBeTruthy();
  expect(
    screen
      .getByRole("button", { name: "Raw diff" })
      .getAttribute("aria-pressed"),
  ).toBe("true");
  expect(await screen.findByText("validate(a);")).toBeTruthy();
});

it.each(["scroll", "find", "unrelated"])(
  "ignores %s outside visible raw code",
  async (action) => {
    function changes(value: RevisionNarrative | null) {
      return withClient(
        <div data-testid="pane">
          <div data-testid="other" />
          <ChangesOnlyView
            compare="previous-brief"
            brief={fullBrief}
            model={buildBriefViewModel(fullBrief)}
            narrative={value}
            skipReason={null}
            delta={null}
            rawSpanDiff={rawDiffQuery("prev1234")}
          />
        </div>,
      );
    }
    const { rerender } = render(changes(null));
    await screen.findByText("validate(a);");
    const pane = screen.getByTestId("pane");
    pane.hidden = action !== "unrelated";
    if (action === "find") {
      fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    } else {
      fireEvent.scroll(
        action === "scroll" ? window : screen.getByTestId("other"),
      );
    }
    pane.hidden = false;
    rerender(changes(narrative));
    expect(
      screen
        .getByRole("button", { name: "Raw diff" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  },
);

it.each(["pointer", "find", "wheel", "page"])(
  "keeps the same raw table after %s when prose arrives",
  async (interaction) => {
    function renderChanges(value: RevisionNarrative | null) {
      return withClient(
        <ChangesOnlyView
          compare="previous-brief"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={value}
          skipReason={null}
          delta={null}
          rawSpanDiff={rawDiffQuery("prev1234")}
        />,
      );
    }
    const { rerender } = render(renderChanges(null));
    const line = await screen.findByText("validate(a);");
    if (interaction === "find") {
      fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    } else if (interaction === "wheel") {
      fireEvent.wheel(line);
    } else if (interaction === "page") {
      fireEvent.keyDown(window, { key: "PageDown" });
      fireEvent.scroll(window);
    } else {
      fireEvent.pointerDown(line);
    }
    rerender(renderChanges(narrative));
    expect(line.isConnected).toBe(true);
    expect(
      screen
        .getByRole("button", { name: "Raw diff" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  },
);

it("keeps effects and the Checkpoint commit without a lead", () => {
  const partial = {
    ...delta,
    summary: "",
    baselineIndex: null,
    headIndex: 3,
    baselineSha: "abcdef12345",
    effects: [
      {
        support: [{ chunkId: "c1", side: "new" as const, line: 1 }],
      },
    ],
  };
  render(
    withClient(
      <ChangesOnlyView
        compare="last-review"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={null}
        skipReason={null}
        delta={partial}
      />,
    ),
  );
  expect(
    screen.getByRole("heading", { name: "Change details", level: 2 }),
  ).toBeTruthy();
  expect(screen.getByText("abcdef1")).toBeTruthy();
  expect(screen.getByText("Brief 3")).toBeTruthy();
});

it("keeps selected endpoints when skipped prose has no artifact", () => {
  render(
    withClient(
      <ChangesOnlyView
        compare="previous-brief"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        range={{ baseline: 2, head: 3 }}
        narrative={null}
        skipReason="span too large"
        delta={null}
      />,
    ),
  );
  expect(screen.getByText("Brief 2")).toBeTruthy();
  expect(screen.getByText("Brief 3")).toBeTruthy();
  const fallback = screen
    .getByText("Brief 2")
    .closest<HTMLElement>(REVISION_HEADING_SELECTOR);
  fallback?.focus();
  expect(document.activeElement).toBe(fallback);
});

it("keeps open rows when only the navigation callback changes", () => {
  const client = new QueryClient();
  const readSpan = vi.fn(createEvidenceSpanReader());
  const query = rawDiffQuery("prev1234");
  client.setQueryData(query.queryKey, RAW_DIFF);
  const rich: RevisionNarrative = {
    ...narrative,
    chunks: narrative.chunks.map((chunk) => ({
      ...chunk,
      addedRanges: [{ start: 2, end: 2 }],
    })),
    effects: [{ support: [{ chunkId: "rc1", side: "new", line: 2 }] }],
  };
  function renderWithCallback() {
    return withClient(
      <ChangesOnlyView
        compare="previous-brief"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={rich}
        delta={null}
        skipReason={null}
        rawSpanDiff={query}
        evidenceReview={{ chunks: fullBrief.chunks, open: vi.fn(), readSpan }}
      />,
      client,
    );
  }
  const { rerender } = render(renderWithCallback());
  fireEvent.click(screen.getByRole("button", { name: "Supporting code" }));
  expect(readSpan).toHaveBeenCalled();
  readSpan.mockClear();
  rerender(renderWithCallback());
  expect(readSpan).not.toHaveBeenCalled();
});

it("shares parsed evidence for the same span and replaces stale rows", () => {
  const readSpan = createEvidenceSpanReader();
  const first = readSpan(RAW_DIFF).rows.getFileRows("src/a.ts");
  expect(first).toBeDefined();
  expect(readSpan(RAW_DIFF).rows.getFileRows("src/a.ts")).toBe(first);
  const replacement = RAW_DIFF.replace("validate(a);", "validate(b);");
  expect(readSpan(replacement).rows.getFileRows("src/a.ts")).not.toBe(first);
});

it("reads only marked local narrative additions from the Full brief", async () => {
  const rich: RevisionNarrative = {
    ...narrative,
    effects: [{ support: [{ chunkId: "rc1", side: "new", line: 11 }] }],
  };
  const open = vi.fn();
  function renderLocal(pending: boolean) {
    return withClient(
      <ChangesOnlyView
        compare="previous-brief"
        brief={fullBrief}
        model={buildBriefViewModel(fullBrief)}
        narrative={rich}
        delta={null}
        skipReason={null}
        evidenceReview={{
          chunks: fullBrief.chunks,
          marks: pending ? null : previousBriefMarks,
          marksPending: pending,
          open,
        }}
      />,
    );
  }
  const { rerender } = render(renderLocal(true));
  fireEvent.click(screen.getByRole("button", { name: "Supporting code" }));
  expect(screen.getByText("Loading supporting code…")).toBeTruthy();
  rerender(renderLocal(false));
  expect(
    await screen.findByRole("button", { name: "Show in Full brief" }),
  ).toBeTruthy();
});

it("waits for the full diff before recording related evidence", async () => {
  const rich: RevisionNarrative = {
    ...narrative,
    chunks: narrative.chunks.map((chunk) => ({
      ...chunk,
      addedRanges: [{ start: 2, end: 2 }],
    })),
    effects: [
      {
        support: [{ chunkId: "rc1", side: "new", line: 2 }],
        related: { file: "page.js", importLine: 1, line: 2 },
      },
    ],
  };
  expect(screen.queryByText("Revision changes")).toBeNull();
  expect(screen.queryByRole("switch", { name: "Show snippets" })).toBeNull();
  const mark = vi.spyOn(performance, "mark");
  const cache = createFileRowsCache(
    new Map([
      [
        "page.js",
        "@@ -0,0 +1,2 @@\n+import { PERIOD } from './timer.js';\n+export const pageDelay = PERIOD;",
      ],
    ]),
  );
  function renderEvidence(ready: boolean) {
    return withClient(
      <FileRowsProvider cache={ready ? cache : undefined}>
        <ChangesOnlyView
          compare="previous-brief"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={rich}
          skipReason={null}
          delta={null}
          rawSpanDiff={rawDiffQuery("prev1234")}
        />
      </FileRowsProvider>,
    );
  }
  const { rerender } = render(renderEvidence(false));
  const opener = screen.getByRole("button", { name: "Snippet" });
  fireEvent.click(opener);
  expect(await screen.findByText("validate(a);")).toBeTruthy();
  expect(screen.getByText(/Loading supporting code/)).toBeTruthy();
  expect(mark).not.toHaveBeenCalledWith(
    "comparison.evidence.ready",
    expect.anything(),
  );
  rerender(renderEvidence(true));
  expect(
    await screen.findByText("export const pageDelay = PERIOD;"),
  ).toBeTruthy();
  expect(mark).toHaveBeenCalledWith("comparison.evidence.ready", {
    detail: { complete: true },
  });
  mark.mockRestore();
  expect(screen.queryByRole("button", { name: "Back to change" })).toBeNull();
  opener.focus();
  fireEvent.click(opener);
  expect(opener.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(opener);
});

it.each([
  "duplicate",
  "outside",
  "wrong side",
  "missing patch",
  "missing caller",
])("reports incomplete supporting code for %s", async (reason) => {
  const chunks = narrative.chunks.map((chunk) => ({
    ...chunk,
    addedRanges: [{ start: 2, end: 2 }],
    removedRanges: [{ start: 2, end: 2 }],
  }));
  const effect: RevisionEffect = {
    support: [
      {
        chunkId: "rc1",
        side: reason === "wrong side" ? "old" : "new",
        line: reason === "outside" ? 3 : 2,
      },
    ],
  };
  if (reason === "missing caller") {
    effect.related = { file: "page.js", importLine: 1, line: 2 };
  }
  const rich: RevisionNarrative = {
    ...narrative,
    chunks: reason === "duplicate" ? [...chunks, ...chunks] : chunks,
    effects: [effect],
  };
  const patch =
    reason === "missing patch"
      ? RAW_DIFF.replaceAll("src/a.ts", "other.js")
      : RAW_DIFF;
  render(
    withClient(
      <FileRowsProvider cache={createFileRowsCache(new Map())}>
        <ChangesOnlyView
          compare="previous-brief"
          brief={fullBrief}
          model={buildBriefViewModel(fullBrief)}
          narrative={rich}
          skipReason={null}
          delta={null}
          rawSpanDiff={{
            ...rawDiffQuery("prev1234"),
            queryFn: async () => patch,
          }}
        />
      </FileRowsProvider>,
    ),
  );
  expect(screen.queryByText("Revision changes")).toBeNull();
  expect(screen.queryByRole("switch", { name: "Show snippets" })).toBeNull();
  const mark = vi.spyOn(performance, "mark");
  fireEvent.click(screen.getByRole("button", { name: "Snippet" }));
  expect(
    await screen.findByText(/Some supporting lines are unavailable/),
  ).toBeTruthy();
  expect(mark).toHaveBeenCalledWith("comparison.evidence.ready", {
    detail: { complete: false },
  });
  mark.mockRestore();
});
