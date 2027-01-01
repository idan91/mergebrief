// @vitest-environment jsdom
// The in-flow conversation section: verdict strip + digest over canned query
// data. Pins the a11y contract (disclosure buttons carry aria-expanded),
// expansion surviving refetch, the specific error states, the empty state,
// and the reconciliation flip.
import { appI18n } from "../../../../i18n/I18nProvider";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildBriefViewModel,
  type Brief,
  type BriefChunk,
} from "@web/features/brief/model";
import { type ReviewComment } from "@web/features/review/utils";
import {
  createReviewFlowStore,
  ReviewSessionProvider,
  ReviewFlowProvider,
  useReviewSessionActions,
  type ReviewSessionActions,
} from "@web/features/review/session";
import type { ConversationResult } from "../../queries";
import {
  CommentAnchorKinds,
  DiffSides,
  DraftCommentStatuses,
  ReviewCommentSides,
  ThreadSubjectTypes,
} from "types";
import { UnknownValues } from "@web/utils/open-enum/types";
import type { PrConversation } from "../../types";
import {
  parseConversationFilter,
  type ConversationFilter,
} from "../../utils/filter";
import { ConversationSection, type ConversationSectionProps } from ".";
import type { ConversationPlan } from "./types";

import type * as DigestGroupViewModule from "./DigestGroupView";
import type { DigestGroupViewProps } from "./DigestGroupView";
import type * as ThreadDetailModule from "../ThreadRowView/ThreadDetail";
import type { ThreadDetailProps } from "../ThreadRowView/ThreadDetail";

const digestFault = vi.hoisted(() => ({ thrown: false }));

vi.mock("./DigestGroupView", async (importOriginal) => {
  const actual = await importOriginal<typeof DigestGroupViewModule>();
  function FaultyDigestGroupView(props: DigestGroupViewProps) {
    if (digestFault.thrown) {
      throw new Error("digest failed");
    }
    return <actual.DigestGroupView {...props} />;
  }
  return { ...actual, DigestGroupView: FaultyDigestGroupView };
});

const detailRenders = vi.hoisted(() => ({
  threadIds: new Array<number>(),
  /** Whether the bar was open on screen while each detail rendered. */
  barExpanded: new Array<string | null | undefined>(),
}));

vi.mock("../ThreadRowView/ThreadDetail", async (importOriginal) => {
  const actual = await importOriginal<typeof ThreadDetailModule>();
  function CountedThreadDetail(props: ThreadDetailProps) {
    const bar = document.getElementById("conversation-heading");
    detailRenders.threadIds.push(props.row.thread.rootCommentId);
    detailRenders.barExpanded.push(bar?.getAttribute("aria-expanded"));
    return <actual.ThreadDetail {...props} />;
  }
  return { ...actual, ThreadDetail: CountedThreadDetail };
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  detailRenders.threadIds.length = 0;
  detailRenders.barExpanded.length = 0;
});

/** The composer's durable draft, read where it actually lives. */
function getReplyDraft(threadId: number): string | null {
  return sessionStorage.getItem(`mergebrief.replyDraft.${threadId}`);
}

const BRIEF_ID = "db:42:7:base:head";

function chunk(id: string, file: string): BriefChunk {
  return {
    id,
    changeGroupId: "g1",
    file,
    concern: "implementation",
    role: "core",
    loc: { added: 1, deleted: 0 },
    addedRanges: [],
    removedRanges: [],
    riskSurface: [],
    diff: [
      { kind: "ctx", content: "a", oldLine: 9, newLine: 9 },
      { kind: "add", content: "b", newLine: 10 },
    ],
  } as BriefChunk;
}

function conversation(): PrConversation {
  return {
    threads: [
      {
        rootCommentId: 9001,
        path: "src/a.ts",
        line: 10,
        side: ReviewCommentSides.RIGHT,
        subjectType: ThreadSubjectTypes.LINE,
        isResolved: false,
        isOutdated: false,
        comments: [
          {
            commentId: 9001,
            author: { login: "alice", isBot: false },
            body: "This null check looks inverted.",
            createdAt: "2026-07-01T10:00:00Z",
            url: "https://example.test/c/9001",
          },
        ],
        hasMoreComments: false,
      },
      {
        rootCommentId: 9002,
        path: "src/a.ts",
        line: 10,
        side: ReviewCommentSides.RIGHT,
        subjectType: ThreadSubjectTypes.LINE,
        isResolved: true,
        isOutdated: false,
        comments: [
          {
            commentId: 9002,
            author: { login: "checkbot", isBot: true },
            body: "Consider a guard clause.",
            createdAt: "2026-07-01T11:00:00Z",
            url: "https://example.test/c/9002",
          },
        ],
        hasMoreComments: false,
      },
    ],
    reviews: [
      {
        reviewId: 500,
        author: { login: "alice", isBot: false },
        state: "CHANGES_REQUESTED",
        body: "needs work",
        submittedAt: "2026-07-01T10:00:00Z",
        url: "https://example.test/r/500",
      },
    ],
    prComments: [],
    hasMoreThreads: false,
    hasMoreReviews: false,
    hasMorePrComments: false,
  };
}

const planQueryCalls = { count: () => 0 };

function plan(results: ConversationResult[]): ConversationPlan {
  let call = 0;
  planQueryCalls.count = () => call;
  const descriptor = {
    queryKey: ["conversation", "42", 7] as const,
    queryFn: async () => {
      const result = results[Math.min(call, results.length - 1)];
      call += 1;
      if (result === undefined) {
        throw new Error("plan exhausted");
      }
      return result;
    },
    staleTime: 0,
    retry: false,
  };
  // Structural stand-in for the real descriptor (test-only escape hatch).
  return {
    queryOptions: descriptor as unknown as ConversationPlan["queryOptions"],
    postReply: vi.fn(async () => ({ kind: "posted", commentId: 1 }) as const),
  };
}

const providerBrief: Brief = {
  artifactKind: "brief",
  pr: {
    repo: "acme/widgets",
    number: 7,
    title: "t",
    url: "https://example.com/pr/7",
    sha: "head1234",
    description: "",
  },
  summary: "s",
  changeGroups: [
    {
      id: "g1",
      title: "g",
      summary: "g",
      dominantCategory: "bugfix",
      secondaryCategories: [],
      uncertain: false,
      uncertainBetween: [],
    },
  ],
  chunks: [chunk("c1", "src/a.ts")],
  concernView: [],
};
const providerModel = buildBriefViewModel(providerBrief);

/** Live handle into the session store's actions. */
interface SessionTap {
  actions: ReviewSessionActions | undefined;
}

function SessionTapProbe({ tap }: { tap: SessionTap }) {
  tap.actions = useReviewSessionActions();
  return null;
}

function renderSection(
  overrides: Partial<ConversationSectionProps> & {
    plan: ConversationPlan;
    /** Seeded into sessionStorage, the composer's only draft source. */
    replyDrafts?: Record<string, string>;
  },
) {
  const { replyDrafts, ...propOverrides } = overrides;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  // The reply composer reads announce from the ReviewFlow store, wrap the
  // real action so copy is observable as a call.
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
  const announce = vi.fn(flowStore.getState().actions.announce);
  flowStore.setState({
    actions: { ...flowStore.getState().actions, announce },
  });
  const tap: SessionTap = { actions: undefined };
  const props: ConversationSectionProps = {
    chunks: [chunk("c1", "src/a.ts")],
    localComments: [],
    submittedReviewIds: [],
    jumpToChunk: vi.fn(),
    markCommentsSubmitted: vi.fn(),
    // Tests exercise the EXPANDED section; the collapsed header is covered
    // by its own cases.
    open: true,
    onToggle: vi.fn(),
    ...propOverrides,
  };
  const ui = (current: ConversationSectionProps | null) => (
    <QueryClientProvider client={client}>
      <ReviewSessionProvider briefId={BRIEF_ID} model={providerModel}>
        <ReviewFlowProvider store={flowStore}>
          <SessionTapProbe tap={tap} />
          {current === null ? null : <ConversationSection {...current} />}
        </ReviewFlowProvider>
      </ReviewSessionProvider>
    </QueryClientProvider>
  );
  if (replyDrafts !== undefined) {
    for (const [threadId, body] of Object.entries(replyDrafts)) {
      sessionStorage.setItem(`mergebrief.replyDraft.${threadId}`, body);
    }
  }
  const view = render(ui(props));
  // Unmounts ONLY the section: the probe stays mounted, so the composer's
  // unmount write to the store is observable, which it would not be if the
  // whole tree (the store with it) went away.
  const unmountSection = () => {
    act(() => {
      view.rerender(ui(null));
    });
  };
  const closeSection = () => view.rerender(ui({ ...props, open: false }));
  const openSection = () => view.rerender(ui({ ...props, open: true }));
  return {
    client,
    props,
    view,
    announce,
    tap,
    unmountSection,
    openSection,
    closeSection,
  };
}

function ready(): ConversationResult {
  return { kind: "ready", conversation: conversation() };
}

describe("ConversationSection", () => {
  it("pauses shared history until Conversation reopens", async () => {
    const queryFn = vi.fn().mockResolvedValue({ reviews: [] });
    const queryKey = ["history"];
    const { client, closeSection, openSection } = renderSection({
      plan: {
        ...plan([ready()]),
        sharedReviews: { queryOptions: { queryKey, queryFn } },
      },
    });
    expect(queryFn).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Reviews shared through MergeBrief" }),
    );
    expect(await screen.findByText(/No shared reviews/)).toBeTruthy();
    closeSection();
    await act(async () => {
      await client.invalidateQueries({ queryKey });
    });
    expect(queryFn).toHaveBeenCalledTimes(1);
    openSection();
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
  });

  it("hides cached history when a refresh denies access", async () => {
    const queryFn = vi
      .fn()
      .mockResolvedValueOnce({
        reviews: [
          {
            reviewId: 15,
            account: "sam",
            head: "prior",
            outcome: "approve",
            body: "old words",
            comments: [],
          },
        ],
      })
      .mockRejectedValue(new Error("private details"));
    const { client } = renderSection({
      plan: {
        ...plan([ready()]),
        sharedReviews: { queryOptions: { queryKey: ["history"], queryFn } },
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Reviews shared through MergeBrief" }),
    );
    expect(await screen.findByText("old words")).toBeTruthy();
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["history"] });
    });
    expect(
      await screen.findByText(/could not load shared reviews/i),
    ).toBeTruthy();
    expect(screen.queryByText("old words")).toBeNull();
    expect(screen.queryByText("private details")).toBeNull();
  });

  it("keeps the shared reviews on screen while they refresh", async () => {
    const shared = {
      reviewId: 519,
      account: "sam",
      head: "prior",
      outcome: "comment",
      body: "old words",
      comments: [],
    } as const;
    const queryFn = vi
      .fn()
      .mockResolvedValueOnce({ reviews: [shared] })
      .mockReturnValueOnce(new Promise(() => undefined));
    const { client } = renderSection({
      plan: {
        ...plan([ready()]),
        sharedReviews: { queryOptions: { queryKey: ["history"], queryFn } },
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Reviews shared through MergeBrief" }),
    );
    expect(await screen.findByText("old words")).toBeTruthy();
    act(() => {
      void client.invalidateQueries({ queryKey: ["history"] });
    });
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    expect(screen.getByText("old words")).toBeTruthy();
    expect(screen.queryByText(/Loading shared reviews/)).toBeNull();
  });

  it("opens the original revision and text by GitHub review id", async () => {
    const shared = {
      reviewId: 519,
      account: "sam",
      head: "prior",
      outcome: "comment",
      body: "line one\n\nSubmitted with MergeBrief",
      comments: [{ filePath: "gone.ts", body: "old file" }],
    } as const;
    renderSection({
      plan: {
        ...plan([ready()]),
        sharedReviews: {
          queryOptions: {
            queryKey: ["history"],
            queryFn: async () => ({ reviews: [shared] }),
          },
          url: "https://github.com/org/example/pull/7",
        },
      },
    });
    const toggle = screen.getByRole("button", {
      name: "Reviews shared through MergeBrief",
    });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    const link = await screen.findByRole("link", {
      name: "GitHub review #519",
    });
    expect(link.getAttribute("href")).toBe(
      "https://github.com/org/example/pull/7#pullrequestreview-519",
    );
    expect(screen.getByText("prior")).toBeTruthy();
    expect(screen.getByText(/Submitted with MergeBrief/).textContent).toBe(
      shared.body,
    );
    expect(screen.getByText("old file")).toBeTruthy();
  });

  it("links only a displayed opening review and focuses its thread", async () => {
    const data = conversation();
    const human = data.threads[0]!;
    const opening = human.comments[0]!;
    const linked = { ...human, comments: [{ ...opening, reviewId: 500 }] };
    const reviews = [
      { ...data.reviews[0]!, body: "Please check `validate()`." },
    ];
    const orphan = {
      ...human,
      rootCommentId: 9003,
      comments: [
        { ...opening, commentId: 9003, reviewId: 501, body: "Unlinked" },
        { ...opening, commentId: 9004, reviewId: 500, body: "A later reply" },
      ],
    };
    renderSection({
      plan: plan([
        {
          kind: "ready",
          conversation: { ...data, reviews, threads: [linked, orphan] },
        },
      ]),
    });
    const review = await screen.findByRole("list", { name: "Review verdicts" });
    const code = within(review).getByText("validate()");
    expect(code.tagName).toBe("CODE");
    const links = within(review).getAllByRole("button");
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent).toBe("src/a.ts:10");
    const origin = screen.getByText(/^Review by @/).parentElement;
    expect(origin?.querySelector("bdi")?.className).toBe("sr-only");
    expect(origin?.textContent).toContain("Line 10");
    const unlinked = screen.getByText("No linked review");
    expect(unlinked.parentElement?.hasAttribute("data-continuation")).toBe(
      true,
    );
    expect(unlinked.parentElement?.textContent).toContain("Line 10");
    expect(unlinked.parentElement?.querySelector("bdi")?.className).toBe(
      "sr-only",
    );
    const toggle = screen.getByRole("button", {
      name: /This null check looks inverted/,
    });
    fireEvent.click(toggle);
    fireEvent.click(links[0]!);
    await waitFor(() => expect(document.activeElement).toBe(toggle));
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("marks the mentions in a review body on the verdict strip", async () => {
    const data = conversation();
    const reviews = data.reviews.map((review) => ({
      ...review,
      body: "needs work, ask @bob about `@decorator` and `run()`",
    }));
    renderSection({
      plan: plan([{ kind: "ready", conversation: { ...data, reviews } }]),
    });

    expect(await screen.findByText("Changes requested")).toBeDefined();
    const marked = screen
      .getAllByTestId("mention")
      .map((node) => node.textContent);
    expect(marked).toEqual(["@bob"]);
    expect(screen.getByText("@decorator").tagName).toBe("CODE");
    expect(screen.getByText("run()").tagName).toBe("CODE");
  });

  it.each([
    "```ts\nconst value = `hello`;\n```",
    "Use ``a`b`` here",
    "~~~ts\n`hi`\n~~~",
  ])("preserves review source with complex delimiters %s", async (body) => {
    const data = conversation();
    const reviews = data.reviews.map((review) => ({ ...review, body }));
    renderSection({
      plan: plan([{ kind: "ready", conversation: { ...data, reviews } }]),
    });
    const list = await screen.findByRole("list", { name: "Review verdicts" });
    expect(list.textContent).toContain(body);
    expect(list.querySelector("code")).toBeNull();
  });

  it("renders a review of an unknown state without a verdict chip", async () => {
    const data = conversation();
    const review = {
      reviewId: 501,
      author: { login: "dana", isBot: false },
      state: UnknownValues.UNKNOWN,
      body: "a verdict this tab predates",
      url: "https://example.test/r/501",
    };
    renderSection({
      plan: plan([
        { kind: "ready", conversation: { ...data, reviews: [review] } },
      ]),
    });
    expect(
      await screen.findByText("a verdict this tab predates"),
    ).toBeDefined();
    expect(screen.getAllByText("@dana").length).toBeGreaterThan(0);
    for (const label of [
      "Approved",
      "Changes requested",
      "Commented",
      "Dismissed",
    ]) {
      expect(screen.queryByText(label)).toBeNull();
    }
  });

  it("omits the count line without a cutoff and marks nothing", async () => {
    renderSection({ plan: plan([ready()]) });
    await screen.findByText("Changes requested");
    expect(screen.queryByText(/new since this brief/)).toBeNull();
    expect(screen.queryByText("New since this brief")).toBeNull();
  });

  it("chips a postdating comment inside the expanded thread detail", async () => {
    renderSection({
      plan: {
        ...plan([ready()]),
        briefGeneratedAt: "2026-07-01T09:00:00Z",
      },
    });
    // Both fixture comments postdate the cutoff.
    const head = await screen.findByRole("button", { name: /^Conversation/ });
    await waitFor(() =>
      expect(head.textContent).toContain("2 new since this brief"),
    );
    expect(await screen.findByText("New since this brief")).toBeDefined();
  });

  it("leaves the reviewer's own submit out of the count and the chip", async () => {
    const withOwn = conversation();
    const ownThread = withOwn.threads[0];
    if (ownThread === undefined) {
      throw new Error("fixture");
    }
    const ownPayload: PrConversation = {
      ...withOwn,
      threads: [
        {
          ...ownThread,
          comments: ownThread.comments.map((comment) => ({
            ...comment,
            reviewId: 500,
          })),
        },
        ...withOwn.threads.slice(1),
      ],
    };
    renderSection({
      plan: {
        ...plan([{ kind: "ready", conversation: ownPayload }]),
        briefGeneratedAt: "2026-07-01T09:00:00Z",
      },
      submittedReviewIds: [500],
    });
    // Only the bot's comment is news; alice's thread is the reviewer's own.
    const head = await screen.findByRole("button", { name: /^Conversation/ });
    await waitFor(() =>
      expect(head.textContent).toContain("1 new since this brief"),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: /This null check looks inverted/,
      }),
    );
    await screen.findByText("Yours");
    expect(screen.queryByText("New since this brief")).toBeNull();
  });

  it("expands a thread row via aria-expanded and jumps to its chunk", async () => {
    const { props } = renderSection({ plan: plan([ready()]) });
    const row = await screen.findByRole("button", {
      name: /This null check looks inverted/,
    });
    expect(row.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Jump to comment" }));
    // The jump carries the thread's diff-row target so the page can land on
    // the comment's row, not the chunk top (post-smoke fix).
    expect(props.jumpToChunk).toHaveBeenCalledWith("c1", {
      rowId: "c1:1",
      threadId: 9001,
    });
  });

  it("keeps expansion across a refetch from state, not entry path", async () => {
    const { client } = renderSection({ plan: plan([ready(), ready()]) });
    const row = await screen.findByRole("button", {
      name: /This null check looks inverted/,
    });
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("false");
    await client.invalidateQueries();
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: /This null check looks inverted/ })
          .getAttribute("aria-expanded"),
      ).toBe("false"),
    );
  });

  it("renders no thread again when the page around the section does", async () => {
    const { openSection } = renderSection({ plan: plan([ready()]) });
    await screen.findByRole("button", { name: /This null check looks/ });
    expect(detailRenders.threadIds).toContain(9001);
    detailRenders.threadIds.length = 0;

    openSection();

    expect(detailRenders.threadIds).toEqual([]);
  });

  it("renders only the toggled thread again", async () => {
    const data = conversation();
    const [thread] = data.threads;
    if (thread === undefined) {
      throw new Error("fixture has no thread");
    }
    const threads = [thread, { ...thread, rootCommentId: 9003 }];
    renderSection({
      plan: plan([{ kind: "ready", conversation: { ...data, threads } }]),
    });
    const rows = await screen.findAllByRole("button", {
      name: /This null check looks/,
    });
    const firstRow = rows[0];
    if (firstRow === undefined) {
      throw new Error("no thread row rendered");
    }
    detailRenders.threadIds.length = 0;

    fireEvent.click(firstRow);

    expect(firstRow.getAttribute("aria-expanded")).toBe("false");
    expect(detailRenders.threadIds).toEqual([9001]);
  });

  it("opens the bar before it builds the threads", async () => {
    const { openSection } = renderSection({
      plan: plan([ready()]),
      open: false,
    });
    await screen.findByRole("button", { name: /Conversation.*2 threads/ });

    openSection();

    await screen.findByRole("button", { name: /This null check looks/ });
    expect(detailRenders.barExpanded[0]).toBe("true");
  });

  it("builds a linked thread together with the bar that opens on it", async () => {
    const { openSection } = renderSection({
      plan: plan([ready()]),
      open: false,
      focusThreadId: 9001,
    });
    await screen.findByRole("button", { name: /Conversation.*2 threads/ });

    openSection();

    await screen.findByRole("button", { name: /This null check looks/ });
    expect(detailRenders.barExpanded[0]).toBe("false");
  });

  it("starts file labels afresh for unplaced threads and bot groups", async () => {
    const data = conversation();
    const paths = ["src/b.ts", "src/b.ts", "src/c.ts"];
    const threads = data.threads.flatMap((thread) =>
      paths.map((path, index) => ({
        ...thread,
        path,
        rootCommentId: thread.rootCommentId * 10 + index,
      })),
    );
    renderSection({
      plan: plan([{ kind: "ready", conversation: { ...data, threads } }]),
    });
    fireEvent.click(
      await screen.findByRole("button", { name: /checkbot.*3 threads/ }),
    );
    const labels = screen.getAllByText(/src\/[bc]\.ts/, { selector: "bdi" });
    expect(labels.map((label) => label.classList.contains("sr-only"))).toEqual([
      false,
      true,
      false,
      false,
      true,
      false,
    ]);
  });

  it("aggregates bot threads into one disclosure per bot author", async () => {
    renderSection({ plan: plan([ready()]) });
    const botRow = await screen.findByRole("button", {
      name: /checkbot.*1 thread .*0 open/,
    });
    fireEvent.click(botRow);
    expect(
      screen.getByRole("button", { name: /Consider a guard clause/ }),
    ).toBeDefined();
  });

  it("keeps the collapsed bot-group chip factual for all-outdated groups", async () => {
    const base = conversation();
    const botThread = base.threads[1];
    if (botThread === undefined) {
      throw new Error("fixture");
    }
    const payload: PrConversation = {
      ...base,
      threads: [
        {
          ...botThread,
          isOutdated: true,
          // Unresolved AND outdated: the group chip must still read
          // outdated, not open.
          isResolved: false,
        },
      ],
    };
    // Outdated threads drop their line on the wire.
    const outdatedPayload: PrConversation = {
      ...payload,
      threads: payload.threads.map((thread) => {
        const { line: _line, side: _side, ...rest } = thread;
        return rest;
      }),
    };
    renderSection({
      plan: plan([{ kind: "ready", conversation: outdatedPayload }]),
    });
    const botRow = await screen.findByRole("button", {
      name: /checkbot/,
    });
    expect(botRow.textContent).toContain("Outdated");
  });

  it("shows the teaching empty state", async () => {
    renderSection({
      plan: plan([
        {
          kind: "ready",
          conversation: {
            threads: [],
            reviews: [],
            prComments: [],
            hasMoreThreads: false,
            hasMoreReviews: false,
            hasMorePrComments: false,
          },
        },
      ]),
    });
    expect(
      await screen.findByText(/Comments appear here as teammates review/),
    ).toBeDefined();
  });

  it("shows specific copy per failure kind", async () => {
    renderSection({ plan: plan([{ kind: "unavailable" }]) });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(
      /GitHub or the MergeBrief server is unreachable/,
    );
    cleanup();
    renderSection({ plan: plan([{ kind: "unauthorized" }]) });
    expect(await screen.findByText(/session expired/)).toBeDefined();
    cleanup();
    renderSection({ plan: plan([{ kind: "not-found" }]) });
    expect(
      await screen.findByText(/no longer accessible on\s+GitHub/),
    ).toBeDefined();
    cleanup();
    // A thrown queryFn (malformed 200) renders the unexpected-response copy.
    const throwing = plan([{ kind: "unavailable" }]);
    (throwing.queryOptions as { queryFn: unknown }).queryFn = async () => {
      throw new Error("malformed");
    };
    renderSection({ plan: throwing });
    expect(await screen.findByText(/unexpected response/)).toBeDefined();
  });

  it("labels standalone PR comments once without an empty thread list", async () => {
    const payload: PrConversation = {
      ...conversation(),
      reviews: [],
      threads: [],
      prComments: [
        {
          commentId: 30_001,
          author: { login: "carol", isBot: false },
          body: "Thanks for checking.",
          createdAt: "2026-07-02T09:00:00Z",
          url: "https://example.test/i/30001",
        },
      ],
    };
    renderSection({ plan: plan([{ kind: "ready", conversation: payload }]) });
    await screen.findByText("Thanks for checking.");
    expect(
      screen.getByRole("heading", { name: "General comments", level: 3 }),
    ).toBeDefined();
    expect(screen.queryByText("Pull-request conversation")).toBeNull();
    expect(screen.getAllByRole("list")).toHaveLength(1);
  });

  it("shares the ~50-row budget between thread rows and PR-level comments", async () => {
    const base = conversation();
    const manyThreads = Array.from({ length: 50 }, (_, index) => ({
      ...base.threads[0]!,
      rootCommentId: 20_000 + index,
      comments: [
        { ...base.threads[0]!.comments[0]!, commentId: 20_000 + index },
      ],
    }));
    const payload: PrConversation = {
      ...base,
      // All threads unanchored (general group) so they compete with the
      // PR-level comments for one budget.
      threads: manyThreads.map((thread) => ({
        ...thread,
        path: "src/not-in-brief.ts",
      })),
      prComments: [
        {
          commentId: 30_001,
          author: { login: "carol", isBot: false },
          body: "beyond the budget",
          createdAt: "2026-07-02T09:00:00Z",
          url: "https://example.test/i/30001",
        },
      ],
    };
    renderSection({ plan: plan([{ kind: "ready", conversation: payload }]) });
    await screen.findAllByRole("button", { name: /This null check/ });
    // 50 thread rows consume the budget: the PR comment hides behind
    // Show more and reveals on click.
    expect(screen.queryByText(/beyond the budget/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Show 1 more/ }));
    expect(screen.getByText(/beyond the budget/)).toBeDefined();
  });

  it("reveals hidden threads and comments behind one button", async () => {
    const base = conversation();
    const thread = base.threads[0]!;
    const threads = Array.from({ length: 60 }, (_, index) => ({
      ...thread,
      rootCommentId: 20_000 + index,
      path: "src/not-in-brief.ts",
      comments: [{ ...thread.comments[0]!, commentId: 20_000 + index }],
    }));
    const prComments = Array.from({ length: 5 }, (_, index) => ({
      commentId: 30_000 + index,
      author: { login: "carol", isBot: false },
      body: "beyond the budget",
      createdAt: "2026-07-02T09:00:00Z",
      url: "https://example.test/i/30000",
    }));
    const payload: PrConversation = { ...base, threads, prComments };
    renderSection({ plan: plan([{ kind: "ready", conversation: payload }]) });
    await screen.findAllByRole("button", { name: /This null check/ });

    const [more, ...others] = screen.getAllByRole("button", { name: /^Show/ });
    expect(more?.textContent).toBe("Show 15 more");
    expect(others).toEqual([]);

    fireEvent.click(more!);
    expect(screen.getAllByText(/beyond the budget/)).toHaveLength(5);
    expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
  });

  it("flips drafts the reconciliation proved posted", async () => {
    const localDraft: ReviewComment = {
      id: "ghost-draft",
      anchor: {
        kind: CommentAnchorKinds.LINE,
        chunkId: "c1",
        file: "src/a.ts",
        side: DiffSides.NEW,
        startLine: 10,
        endLine: 10,
        rowIds: ["c1:1"],
        selectedText: "b",
      },
      body: "This null check looks inverted.",
      status: DraftCommentStatuses.DRAFT,
      collapsed: false,
    };
    const withOwn = conversation();
    const ownThread = withOwn.threads[0];
    if (ownThread === undefined) {
      throw new Error("fixture");
    }
    const ownPayload: PrConversation = {
      ...withOwn,
      threads: [
        {
          ...ownThread,
          comments: [{ ...ownThread.comments[0]!, reviewId: 500 }],
        },
        ...withOwn.threads.slice(1),
      ],
    };
    const { props } = renderSection({
      plan: plan([{ kind: "ready", conversation: ownPayload }]),
      localComments: [localDraft],
      submittedReviewIds: [500],
    });
    await waitFor(() =>
      expect(props.markCommentsSubmitted).toHaveBeenCalledWith(["ghost-draft"]),
    );
    // The own thread carries the "Yours" tag.
    expect(screen.getByText("Yours")).toBeDefined();
  });
});

async function openThread() {
  const row = await screen.findByRole("button", {
    name: /This null check looks inverted/,
  });
  expect(row.getAttribute("aria-expanded")).toBe("true");
  return row;
}

describe("thread resolution wiring", () => {
  it("uses the latest thread status when first opening after a refresh", async () => {
    const refreshed = conversation();
    const resolved = { ...refreshed.threads[0]!, isResolved: true };
    const { client, openSection } = renderSection({
      open: false,
      plan: plan([
        ready(),
        {
          kind: "ready",
          conversation: { ...refreshed, threads: [resolved] },
        },
      ]),
    });
    await screen.findByRole("button", { name: /Conversation.*2 threads/ });
    await client.invalidateQueries();
    await screen.findByRole("button", { name: /Conversation.*1 thread/ });
    openSection();
    const row = await screen.findByRole("button", {
      name: /This null check looks inverted/,
    });
    expect(row.getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps the initially open thread visible after resolving it", async () => {
    const setResolved = vi.fn(async () => ({
      kind: "done" as const,
      resolved: true,
      alreadyInTargetState: false,
    }));
    const refreshed = conversation();
    const resolved = { ...refreshed.threads[0]!, isResolved: true };
    renderSection({
      plan: {
        ...plan([
          ready(),
          {
            kind: "ready",
            conversation: { ...refreshed, threads: [resolved] },
          },
        ]),
        resolution: {
          canResolve: true,
          setResolved,
          refetchCapability: vi.fn(),
        },
      },
    });
    const row = await openThread();
    fireEvent.click(screen.getByTestId("thread-resolve"));
    await waitFor(() => expect(setResolved).toHaveBeenCalledWith(9001, true));
    await screen.findByRole("button", { name: /Unresolve/ });
    expect(row.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() =>
      expect((planQueryCalls.count as () => number)()).toBeGreaterThanOrEqual(
        2,
      ),
    );
  });
});

describe("ReplyComposer", () => {
  it("posts a reply, clears the draft, announces, and refetches", async () => {
    const { props, announce } = renderSection({
      plan: plan([ready(), ready()]),
      replyDrafts: { "9001": "a follow-up" },
    });
    await openThread();
    const textarea = screen.getByLabelText(/Reply \(posts to GitHub/);
    expect((textarea as HTMLTextAreaElement).value).toBe("a follow-up");
    fireEvent.click(screen.getByRole("button", { name: "Reply" }));
    // The body rides the request: one external write, no draft behind it.
    await waitFor(() =>
      expect(props.plan.postReply).toHaveBeenCalledWith(9001, "a follow-up"),
    );
    // The durable draft clears on the commit point.
    await waitFor(() => expect(getReplyDraft(9001)).toBeNull());
    expect(announce).toHaveBeenCalledWith(
      "Reply posted to GitHub under your account.",
    );
    // The post-success refetch is the evict-on-write round trip: the query
    // must run again (two fetches total).
    await waitFor(() =>
      expect((planQueryCalls.count as () => number)()).toBeGreaterThanOrEqual(
        2,
      ),
    );
  });
});

describe("disclosure and focus behaviour", () => {
  it("the heading is a focusable disclosure, summary visible collapsed", async () => {
    const onToggle = vi.fn();
    renderSection({ plan: plan([ready()]), open: false, onToggle });
    const toggle = await screen.findByRole("button", {
      name: /Conversation.*2 threads.*1.*open/,
    });
    // A button is natively focusable, the C shortcut's focus target.
    expect(toggle.id).toBe("conversation-heading");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const twist = toggle.querySelector('[data-icon="caret-down"]');
    expect(twist?.getAttribute("data-rotation")).toBe("270");
    // Collapsed: the digest is hidden, the summary is not.
    expect(screen.queryByText("Changes requested")).toBeNull();
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("an untouched composer twin never clobbers the saved draft on unmount", async () => {
    // sessionStorage holds a draft; this composer instance mounts WITH it and
    // the user never edits here (the twin at the chunk did the typing). Its
    // unmount must not write anything, especially not an empty body.
    const { unmountSection } = renderSection({
      plan: plan([ready()]),
      replyDrafts: { "9001": "typed at the chunk twin" },
    });
    await openThread();
    unmountSection();
    expect(getReplyDraft(9001)).toBe("typed at the chunk twin");
  });
});

// ---------------------------------------------------------------------------
// Outdated-thread revision jump.
// ---------------------------------------------------------------------------

function outdatedHumanConversation(anchorSha: string): PrConversation {
  return {
    threads: [
      {
        rootCommentId: 7777,
        path: "src/a.ts",
        subjectType: ThreadSubjectTypes.LINE,
        isResolved: false,
        isOutdated: true,
        anchorSha,
        comments: [
          {
            commentId: 7777,
            author: { login: "alice", isBot: false },
            body: "old comment on an earlier revision",
            createdAt: "2026-07-01T10:00:00Z",
            url: "https://example.test/c/7777",
          },
        ],
        hasMoreComments: false,
      },
    ],
    reviews: [],
    prComments: [],
    hasMoreThreads: false,
    hasMoreReviews: false,
    hasMorePrComments: false,
  };
}

function jumpPlan(
  anchorSha: string,
  knownHeads: string[],
  onJump = vi.fn(),
): { plan: ConversationPlan; onJump: ReturnType<typeof vi.fn> } {
  return {
    plan: {
      ...plan([
        { kind: "ready", conversation: outdatedHumanConversation(anchorSha) },
      ]),
      revisionJump: {
        knownHeads: new Set(knownHeads),
        currentHeadSha: "anchor-0",
        onJump,
      },
    },
    onJump,
  };
}

describe("ConversationSection outdated-thread revision jump", () => {
  it("offers an enabled jump when the anchor was a briefed head", async () => {
    const { plan: jp, onJump } = jumpPlan("anchor-1", ["anchor-1"]);
    renderSection({ plan: jp });
    const row = await screen.findByRole("button", {
      name: /old comment on an earlier revision/i,
    });
    fireEvent.click(row);
    const jump = await screen.findByRole("button", {
      name: /jump to revision/i,
    });
    expect(jump.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(jump);
    expect(onJump).toHaveBeenCalledWith("anchor-1", 7777);
  });

  it("disables the jump focusably when the anchor was never briefed", async () => {
    const { plan: jp, onJump } = jumpPlan("anchor-x", ["anchor-1"]);
    renderSection({ plan: jp });
    const row = await screen.findByRole("button", {
      name: /old comment on an earlier revision/i,
    });
    fireEvent.click(row);
    const jump = await screen.findByRole("button", {
      name: /jump to revision/i,
    });
    expect(jump.getAttribute("aria-disabled")).toBe("true");
    const reason = document.getElementById(
      jump.getAttribute("aria-describedby") ?? "",
    );
    expect(reason?.textContent).toMatch(/never briefed/i);
    fireEvent.click(jump);
    expect(onJump).not.toHaveBeenCalled();
  });

  it("reveals a target behind the show-more cap before landing", async () => {
    // 51 unresolved threads + a resolved target: sorted last (resolved sinks),
    // it falls past the 50-row cap and would never render, the landing
    // effect must lift the cap for its group first.
    const filler = Array.from({ length: 51 }, (_, i) => {
      const id = 20_000 + i;
      return {
        rootCommentId: id,
        path: "src/a.ts",
        line: 10,
        side: ReviewCommentSides.RIGHT,
        subjectType: ThreadSubjectTypes.LINE,
        isResolved: false,
        isOutdated: false,
        comments: [
          {
            commentId: id,
            author: { login: `human${String(i)}`, isBot: false },
            body: `filler ${String(i)}`,
            createdAt: "2026-07-01T10:00:00Z",
            url: `https://example.test/c/${String(id)}`,
          },
        ],
        hasMoreComments: false,
      };
    });
    const target = {
      rootCommentId: 30_001,
      path: "src/a.ts",
      line: 10,
      side: ReviewCommentSides.RIGHT,
      subjectType: ThreadSubjectTypes.LINE,
      isResolved: true,
      isOutdated: false,
      comments: [
        {
          commentId: 30_001,
          author: { login: "alice", isBot: false },
          body: "the capped target",
          createdAt: "2026-07-01T10:00:00Z",
          url: "https://example.test/c/30001",
        },
      ],
      hasMoreComments: false,
    };
    const payload: PrConversation = {
      threads: [...filler, target],
      reviews: [],
      prComments: [],
      hasMoreThreads: false,
      hasMoreReviews: false,
      hasMorePrComments: false,
    };
    renderSection({
      plan: plan([{ kind: "ready", conversation: payload }]),
      focusThreadId: 30_001,
    });
    // Without the reveal, this row is sliced out by GROUP_ROW_CAP and the
    // landing effect polls into nothing.
    await waitFor(() =>
      expect(
        document.querySelector('[data-conversation-section-thread="30001"]'),
      ).not.toBeNull(),
    );
  });

  it("marks its smooth landing scroll for the landing hold", async () => {
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");
    const endSmoothScroll = vi.fn();
    const beginSmoothScroll = vi.fn(() => endSmoothScroll);
    try {
      const { plan: jp } = jumpPlan("anchor-1", ["anchor-1"]);
      renderSection({ plan: jp, focusThreadId: 7777, beginSmoothScroll });
      await waitFor(() => expect(scrollSpy).toHaveBeenCalled());
      expect(scrollSpy).toHaveBeenCalledWith(
        expect.objectContaining({ behavior: "smooth" }),
      );
      expect(beginSmoothScroll).toHaveBeenCalledOnce();

      window.dispatchEvent(new Event("scrollend"));
      expect(endSmoothScroll).toHaveBeenCalledOnce();
    } finally {
      scrollSpy.mockRestore();
    }
  });

  it("lands with an instant scroll when the viewer prefers reduced motion", async () => {
    // The setup stub's matchMedia always reports matches=false; override it
    // for this test to simulate prefers-reduced-motion: reduce.
    const originalMatchMedia = globalThis.matchMedia;
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");
    globalThis.matchMedia = (query: string) => {
      const list = originalMatchMedia(query);
      return query.includes("prefers-reduced-motion")
        ? new Proxy(list, {
            get: (target, prop) =>
              prop === "matches" ? true : Reflect.get(target, prop),
          })
        : list;
    };
    try {
      const { plan: jp } = jumpPlan("anchor-1", ["anchor-1"]);
      const beginSmoothScroll = vi.fn(() => vi.fn());
      renderSection({ plan: jp, focusThreadId: 7777, beginSmoothScroll });
      await waitFor(() => expect(scrollSpy).toHaveBeenCalled());
      expect(scrollSpy).toHaveBeenCalledWith(
        expect.objectContaining({ behavior: "auto" }),
      );
      expect(beginSmoothScroll).not.toHaveBeenCalled();
    } finally {
      globalThis.matchMedia = originalMatchMedia;
      scrollSpy.mockRestore();
    }
  });

  it("lands on the ?thread= target by auto-expanding its row", async () => {
    const { plan: jp } = jumpPlan("anchor-1", ["anchor-1"]);
    renderSection({ plan: jp, focusThreadId: 7777 });
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    expect(
      await screen.findByLabelText(/Reply \(posts to GitHub/),
    ).toBeDefined();
    // The row carries the jump-target hook the router-driven landing queries…
    expect(
      document.querySelector('[data-conversation-section-thread="7777"]'),
    ).not.toBeNull();
    // …and NOT the inline diff rows' attribute: the section renders above
    // the change groups, so sharing `data-conversation-thread` would shadow
    // the diff row for BriefView's "Jump to comment" landing.
    expect(document.querySelector("[data-conversation-thread]")).toBeNull();
  });

  describe("filter bar", () => {
    /** A conversation with two humans and one bot, each holding a thread. */
    function filterConversation(): PrConversation {
      const base = conversation();
      return {
        ...base,
        reviews: [
          ...base.reviews,
          {
            reviewId: 501,
            author: { login: "bob", isBot: false },
            state: "APPROVED",
            body: "ship it",
            submittedAt: "2026-07-01T12:00:00Z",
            url: "https://example.test/r/501",
          },
          {
            reviewId: 502,
            author: { login: "alice", isBot: false },
            state: "COMMENTED",
            body: "",
            submittedAt: "2026-07-01T13:00:00Z",
            url: "https://example.test/r/502",
          },
        ],
      };
    }

    /** The filter rides as SECTION props, never on the plan, whose identity
     * feeds the memo boundaries that keep the diff off the render path. */
    function filterProps(filter: ConversationFilter) {
      const onFilterChange = vi.fn<(next: ConversationFilter) => void>();
      return {
        plan: plan([{ kind: "ready", conversation: filterConversation() }]),
        filter,
        onFilterChange,
      };
    }

    it("filters the digest, the strip and the PR comments by reviewer", async () => {
      renderSection(filterProps(parseConversationFilter({ reviewers: "bob" })));
      // Bob has no threads, so alice's thread and her verdict both go.
      expect(await screen.findByText("ship it")).toBeDefined();
      expect(screen.queryByText("needs work")).toBeNull();
      expect(screen.queryByText(/This null check looks inverted/)).toBeNull();
    });

    it("teaches a filtered empty state, distinct from the no-conversation one", async () => {
      renderSection(
        filterProps(parseConversationFilter({ reviewers: "nobody-here" })),
      );
      // An unmatched login reconciles away, so the section stays populated,
      // the empty state belongs to a filter that matched a real reviewer.
      expect(await screen.findByText("needs work")).toBeDefined();
      cleanup();
      renderSection(
        filterProps(
          parseConversationFilter({
            reviewers: "bob",
            verdicts: "changes-requested",
          }),
        ),
      );
      expect(
        await screen.findByText("No activity matches these filters."),
      ).toBeDefined();
    });

    it("keeps unfiltered totals in the header, filter state stays out", async () => {
      // The toolbar trigger is the ONE place filter state renders; the
      // header keeps describing the whole conversation, so a hard filter
      // cannot dress totals up as data loss.
      renderSection(filterProps(parseConversationFilter({ reviewers: "bob" })));
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: /^Conversation/ }).textContent,
        ).toMatch(/2 threads · 1 open$/),
      );
      expect(screen.queryByText(/filtered/)).toBeNull();
    });
  });
});

describe("ConversationSection render failure", () => {
  beforeEach(() => {
    digestFault.thrown = true;
    // React reports a caught render error on the console; that is the path under test.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    digestFault.thrown = false;
    vi.restoreAllMocks();
  });

  it("keeps the section bar when the threads cannot be shown", async () => {
    renderSection({ plan: plan([ready()]) });

    expect(
      await screen.findByRole("heading", {
        level: 3,
        name: "The conversation could not be shown",
      }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Refresh/ })).toBeTruthy();
  });

  it("shows the threads again once a refetch brings new data", async () => {
    const { client } = renderSection({ plan: plan([ready(), ready()]) });
    await screen.findByRole("alert");
    digestFault.thrown = false;

    await act(() => client.invalidateQueries());

    expect(
      await screen.findByRole("button", {
        name: /This null check looks inverted/,
      }),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
