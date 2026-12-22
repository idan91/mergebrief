// @vitest-environment jsdom
import type { Equals } from "types/utils";
import type {
  ReadReviewPlansResponse,
  SetReviewPlanResponse,
  ClearReviewPlanResponse,
} from "contract";
import type { z } from "zod/v4";
import type { PrivatePlan } from "../../session/plans/types";
import type {
  planSchema,
  plansSchema,
  setPlanSchema,
  clearPlanSchema,
} from "../../session/plans/schemas";
import type { ReadsWireFields } from "@web/test/wire-fields";
import { QueryClient } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { buildViewerQueryOptions } from "@web/features/account/queries";
import { ViewerStates, type ViewerState } from "@web/features/account/types";
import { renderInRouter } from "@web/test/router";
import { buildBriefViewModel } from "@web/features/brief/model";
import {
  briefFixture,
  makeCombinedResult,
  makeProductDiff,
  mountBriefView,
} from "@web/features/brief/test-utils";
import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";
import { resetMediaQueries, setMediaQueryMatches } from "@web/test/setup";
import {
  createSessionWrites,
  ReviewFlowProvider,
  ReviewSessionProvider,
  useCreateReviewFlowStore,
} from "../../session";
import { MAIN_CONTENT_ID } from "@web/utils/main-content";
import { MyReview } from ".";

const target = { repoId: "42", prNumber: 7, base: "base", head: "head" };
const path = "/api/repos/42/pulls/7/session/plans";
const span = "?base=base&head=head";
const revision = { baseSha: "base", headSha: "head", headIndex: 2 };
const placement = {
  revision,
  target: { kind: "question", id: "g1" },
  evidence: ["src/list.ts:23"],
  assumptions: ["Polling enabled"],
};
const saved = {
  id: "first",
  version: 3,
  original: placement,
  lastVerified: placement,
  decidedAtRevision: revision,
  choice: "revisit",
  wording: "Failed refreshes",
  status: "original",
};

afterEach(() => {
  vi.unstubAllGlobals();
  resetMediaQueries();
});

function createViewerClient() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const viewer: ViewerState = {
    kind: ViewerStates.SIGNED_IN,
    id: "reader",
    avatarUrl: "",
    operator: false,
  };
  client.setQueryData(buildViewerQueryOptions().queryKey, viewer);
  return client;
}

type Answer = (url: string, init: RequestInit) => Response;

async function mountReview(answer: Answer) {
  const client = createViewerClient();
  const request = vi.fn(answer);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) =>
    url.startsWith(path)
      ? request(url, init)
      : new Response(null, { status: 404 }),
  );
  const view = await mountBriefView(
    { writes: createSessionWrites(target) },
    { queryClient: client },
  );
  return { client, request, view };
}

function getReview() {
  return within(screen.getByRole("dialog", { name: "My review" }));
}

async function openReview(answer: Answer) {
  const mounted = await mountReview(answer);
  const toggle = await screen.findByRole("button", { name: "My review" });
  expect(toggle.closest("header")).toBeTruthy();
  fireEvent.click(toggle);
  return { ...mounted, review: getReview() };
}

async function askAboutGroup() {
  const menu = screen.getByRole("button", {
    name: "More for this group",
    description: /Fix the cross-param leak/,
  });
  fireEvent.click(menu);
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Write a private question" }),
  );
  return menu;
}

async function openQuestion(answer: Answer) {
  const mounted = await mountReview(answer);
  const menu = await askAboutGroup();
  return { ...mounted, menu, review: getReview() };
}

it("shows My review only while something is saved in it", async () => {
  const main = document.createElement("main");
  main.id = MAIN_CONTENT_ID;
  main.tabIndex = -1;
  document.body.append(main);
  const { review, menu, client } = await openQuestion((url, init) => {
    if (init.method === "GET") {
      return Response.json({ plans: [] });
    }
    if (init.method === "DELETE") {
      return Response.json({ version: 4 });
    }
    const id = url.slice(path.length + 1, -span.length);
    return Response.json({ plan: { ...saved, id } });
  });
  const question = await review.findByRole("textbox");
  await waitFor(() => expect(document.activeElement).toBe(question));
  const group = review.getByRole<HTMLSelectElement>("combobox");
  expect(group.value).toBe("g1");
  expect(screen.queryByRole("button", { name: "My review" })).toBeNull();

  fireEvent.click(review.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(document.activeElement).toBe(menu));
  expect(screen.queryByRole("button", { name: "My review" })).toBeNull();

  await askAboutGroup();
  fireEvent.click(review.getByRole("button", { name: "Revisit" }));
  await review.findByRole("group", { name: "Failed refreshes" });
  fireEvent.click(review.getByRole("button", { name: "Close" }));
  const toggle = screen.getByRole("button", { name: "My review" });
  fireEvent.click(toggle);

  const item = review.getByRole("group", { name: "Failed refreshes" });
  fireEvent.click(within(item).getByRole("button", { name: "Revisit" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Clear plan" }));
  await waitFor(() => expect(toggle.isConnected).toBe(false));
  fireEvent.click(review.getByRole("button", { name: "Close" }));
  expect(document.activeElement).toBe(main);
  expect(client.isFetching()).toBe(0);
  main.remove();
});

it("shows no My review button when plans cannot be read", async () => {
  const { request } = await mountReview(
    () => new Response(null, { status: 500 }),
  );
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  await screen.findByRole("button", { name: /Start read-through/ });
  expect(screen.queryByRole("button", { name: "My review" })).toBeNull();
});

it("shows saved work first and keeps a private draft when folded", async () => {
  const { review } = await openReview(() => Response.json({ plans: [saved] }));
  await review.findByText("Failed refreshes");
  expect(review.queryByRole("textbox")).toBeNull();
  expect(review.queryByRole("button", { name: "Reload plans" })).toBeNull();
  const add = review.getByRole("button", {
    name: "New question",
    expanded: false,
  });
  fireEvent.click(add);
  expect(document.activeElement).toBe(review.getByRole("combobox"));
  const text = "What happens on retry?";
  fireEvent.change(review.getByRole("textbox"), { target: { value: text } });
  fireEvent.click(review.getByRole("button", { name: "Hide question" }));
  expect(document.activeElement).toBe(add);
  expect(review.queryByRole("textbox")).toBeNull();
  const toggle = screen.getByRole("button", { name: "My review" });
  fireEvent.click(review.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(document.activeElement).toBe(toggle));
  fireEvent.click(toggle);
  fireEvent.click(await review.findByRole("button", { name: "New question" }));
  expect(review.getByRole("textbox")).toBe(review.getByDisplayValue(text));
});

it("keeps the draft and outcome plan reads stable across scopes", async () => {
  const client = createViewerClient();
  const result = makeCombinedResult(target, "2026-12-20T12:00:00.000Z");
  const request = vi.fn(() => Response.json({ plans: [] }));
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.includes("/combined?")) {
      return Response.json({
        state: "current",
        enabled: true,
        canRequest: false,
        result,
      });
    }
    return url.startsWith(path)
      ? request()
      : new Response(null, { status: 404 });
  });
  const view = await mountBriefView(
    {
      brief: { ...briefFixture, productDiff: makeProductDiff() },
      repoId: target.repoId,
      combinedScope: { ...target, viewerId: "reader" },
      writes: createSessionWrites(target),
    },
    { queryClient: client },
  );
  const card = within(await screen.findByRole("article", { name: "Refresh" }));
  await card.findByRole("button", { name: "Save for my review" });
  expect(screen.queryByRole("button", { name: /Product diff/ })).toBeNull();
  await askAboutGroup();
  const review = getReview();
  const field = await review.findByRole("textbox");
  await waitFor(() =>
    expect(client.isFetching({ queryKey: ["review-plans"] })).toBe(0),
  );
  const reads = request.mock.calls.length;
  const wording = "What happens after a timeout?";
  fireEvent.change(field, { target: { value: wording } });
  const marks = {
    baselineSha: "checkpoint",
    headSha: briefFixture.pr.sha,
    baselineLabel: "checkpoint" as const,
    baselineIndex: 1,
    files: [],
  };
  const comparisonPlan = {
    lastReview: {
      marks: {
        queryKey: ["plan-scope-marks"],
        queryFn: () => Promise.resolve(marks),
      },
    },
  };
  view.rerender({ comparisonPlan, searchParams: { view: "changes" } });
  expect(screen.queryByTestId("reading-toolbar")).toBeNull();
  expect(screen.getByDisplayValue(wording)).toBe(field);
  view.rerender({ searchParams: { view: "full" } });
  expect(screen.getByTestId("reading-toolbar")).toBeTruthy();
  expect(screen.getByDisplayValue(wording)).toBe(field);
  await screen.findByRole("article", { name: "Refresh" });
  await waitFor(() =>
    expect(client.isFetching({ queryKey: ["review-plans"] })).toBe(0),
  );
  expect(request).toHaveBeenCalledTimes(reads);
});

it("separates current questions outside the comparison from unplaced plans", async () => {
  const jump = vi.fn();
  const held = {
    ...saved,
    id: "held",
    wording: "Check timeout",
    status: "provisional",
  };
  vi.stubGlobal("fetch", async () => Response.json({ plans: [saved, held] }));

  function ChangesReview() {
    const store = useCreateReviewFlowStore("changes");
    return (
      <ReviewFlowProvider store={store}>
        <MyReview
          target={target}
          readOnly
          groups={briefFixture.changeGroups}
          outsideGroups={new Set(["g1"])}
          jumpToGroup={jump}
        />
      </ReviewFlowProvider>
    );
  }
  const model = buildBriefViewModel(briefFixture);
  await renderInRouter(
    <ReviewSessionProvider briefId="changes" model={model}>
      <ChangesReview />
    </ReviewSessionProvider>,
    createViewerClient(),
  );
  fireEvent.click(await screen.findByRole("button", { name: "My review" }));
  const outside = await screen.findByRole("region", {
    name: "Outside this comparison",
  });
  expect(within(outside).getByText("Failed refreshes")).toBeTruthy();
  expect(within(outside).queryByText("Check timeout")).toBeNull();
  expect(screen.getByText("Check timeout")).toBeTruthy();
  fireEvent.click(
    within(outside).getByRole("button", { name: /Fix the cross-param leak/ }),
  );
  expect(jump).toHaveBeenCalledWith("g1");
});

it.each([true, false])(
  "keeps two questions independent with phone layout set to %s",
  async (phone) => {
    setMediaQueryMatches(MOBILE_QUERY, phone);
    const { review, request } = await openReview((url, init) => {
      if (init.method === "GET") {
        return Response.json({ plans: [saved] });
      }
      const id = url.slice(path.length + 1, -span.length);
      return Response.json({
        plan: {
          ...saved,
          id,
          version: 1,
          choice: "enough-for-now",
          wording: "Keyboard selection",
        },
      });
    });
    fireEvent.click(
      await review.findByRole("button", { name: "New question" }),
    );
    const question = await review.findByRole("textbox", {
      name: "Question (optional)",
    });
    fireEvent.change(review.getByRole("combobox"), { target: { value: "g1" } });
    fireEvent.change(question, { target: { value: "Keyboard selection" } });
    const add = review.getByRole("group", { name: "New question" });
    const save = within(add).getByRole("button", { name: "Enough for now" });
    save.focus();
    fireEvent.click(save);
    await review.findByText("Keyboard selection");
    expect(review.queryByRole("textbox")).toBeNull();
    expect(document.activeElement).toBe(
      review.getByRole("button", { name: "New question" }),
    );
    expect(review.getByText("Failed refreshes")).toBeTruthy();
    for (const [, init] of request.mock.calls) {
      expect(new Headers(init.headers).get("mergebrief-expected-viewer")).toBe(
        "reader",
      );
    }
    expect(request.mock.calls[0]?.[0]).toBe(path + span);
    const [url, init] = request.mock.calls[1]!;
    expect(url).toMatch(
      /^\/api\/repos\/42\/pulls\/7\/session\/plans\/[a-f0-9-]{36}\?base=base&head=head$/,
    );
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({
      target: { kind: "question", id: "g1" },
      choice: "enough-for-now",
      wording: "Keyboard selection",
    });
  },
);

it("changes and clears only the selected question at its saved version", async () => {
  const second = {
    ...saved,
    id: "other",
    wording: "Keyboard selection",
    choice: "enough-for-now",
  };
  const { review, request } = await openReview((url, init) => {
    if (init.method === "GET") {
      return Response.json({ plans: [saved, second] });
    }
    if (init.method === "DELETE") {
      return Response.json({ version: 5 });
    }
    return Response.json({
      plan: { ...saved, choice: "enough-for-now", version: 4 },
    });
  });
  const item = await review.findByRole("group", { name: "Failed refreshes" });
  const row = within(item);
  fireEvent.click(review.getByRole("button", { name: "New question" }));
  const draft = "Check retry after a timeout";
  fireEvent.change(review.getByRole("textbox"), { target: { value: draft } });
  fireEvent.click(row.getByRole("button", { name: "Revisit" }));
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Enough for now" }),
  );
  fireEvent.click(await row.findByRole("button", { name: "Enough for now" }));
  const clear = await screen.findByRole("menuitem", { name: "Clear plan" });
  clear.focus();
  fireEvent.click(clear);
  await waitFor(() =>
    expect(review.queryByText("Failed refreshes")).toBeNull(),
  );
  expect(review.getByText("Keyboard selection")).toBeTruthy();
  expect(review.getByDisplayValue(draft)).toBeTruthy();
  expect(document.activeElement).toBe(
    review.getByRole("heading", { name: "My review" }),
  );
  expect(
    request.mock.calls
      .slice(1)
      .map(([url, init]) => [
        url,
        init.method,
        JSON.parse(init.body as string),
      ]),
  ).toEqual([
    [
      path + "/first" + span,
      "PUT",
      {
        expectedVersion: 3,
        choice: "enough-for-now",
        wording: "Failed refreshes",
      },
    ],
    [path + "/first" + span, "DELETE", { expectedVersion: 4 }],
  ]);
});

it("keeps earlier decisions and unverified questions on their revision", async () => {
  const earlier = {
    baseSha: "prior-base",
    headSha: "prior-head",
    headIndex: 1,
  };
  const original = {
    ...placement,
    revision: earlier,
    assumptions: ["Polling disabled"],
  };
  const changed = {
    ...saved,
    original,
    decidedAtRevision: earlier,
    status: "premise-changed",
    choice: "enough-for-now",
  };
  const held = {
    ...changed,
    id: "held",
    wording: "Check timeout",
    choice: "revisit",
    status: "provisional",
    lastVerified: original,
  };
  const { review } = await openReview(() =>
    Response.json({ plans: [changed, held] }),
  );
  const changedRow = within(
    await review.findByRole("group", { name: "Failed refreshes" }),
  );
  expect(changedRow.getByText("Conditions changed")).toBeTruthy();
  expect(changedRow.getByText(/Polling disabled/)).toBeTruthy();
  expect(changedRow.getByText(/Polling enabled/)).toBeTruthy();
  expect(changedRow.getByText(/Enough for now on revision 1/)).toBeTruthy();
  expect(
    changedRow.queryByRole("button", { name: "Enough for now" }),
  ).toBeNull();
  fireEvent.click(
    changedRow.getByRole("button", { name: "More plan actions" }),
  );
  expect(
    await screen.findByRole("menuitem", { name: "Enough for now" }),
  ).toBeTruthy();
  expect(
    changedRow.getByRole("button", { name: /Fix the cross-param leak/ }),
  ).toBeTruthy();
  const heldRow = within(review.getByRole("group", { name: "Check timeout" }));
  expect(heldRow.getByText(/No verified match/)).toBeTruthy();
  expect(heldRow.getByText(/src\/list.ts:23/)).toBeTruthy();
  expect(heldRow.getByText(/prior-head/)).toBeTruthy();
  expect(
    heldRow.queryByRole("button", { name: /Fix the cross-param leak/ }),
  ).toBeNull();
  expect(heldRow.getByRole("button", { name: "Revisit" })).toBeTruthy();
});

it("freezes writes across the brief after a revision conflict", async () => {
  const { review } = await openReview((_url, init) =>
    init.method === "GET"
      ? Response.json({ plans: [saved] })
      : Response.json(
          { code: "pr-changed-since-read", error: "Conflict" },
          { status: 409 },
        ),
  );
  fireEvent.click(await review.findByRole("button", { name: "Revisit" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Clear plan" }));
  await waitFor(() =>
    expect(review.queryByRole("button", { name: "New question" })).toBeNull(),
  );
  expect(review.getByText("Failed refreshes")).toBeTruthy();
  expect(review.queryByRole("button", { name: "Revisit" })).toBeNull();
});

it("drops private data and closes the panel when the viewer changes", async () => {
  const { review, view, request } = await openReview(() =>
    Response.json({ plans: [saved] }),
  );
  await review.findByText("Failed refreshes");
  const viewer: ViewerState = {
    kind: ViewerStates.SIGNED_IN,
    id: "other",
    avatarUrl: "",
    operator: false,
  };
  view.queryClient.setQueryData(buildViewerQueryOptions().queryKey, viewer);
  await waitFor(() =>
    expect(screen.queryByText("Failed refreshes")).toBeNull(),
  );
  expect(
    await screen.findByRole("button", { name: "My review", expanded: false }),
  ).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(2);
});

it("drops previously saved text when the server revokes access", async () => {
  let allowed = true;
  const { review } = await openReview(() =>
    allowed
      ? Response.json({ plans: [saved] })
      : new Response(null, { status: 403 }),
  );
  fireEvent.click(await review.findByRole("button", { name: "Revisit" }));
  const clear = await screen.findByRole("menuitem", { name: "Clear plan" });
  allowed = false;
  fireEvent.click(clear);
  await review.findByText(/Your plans are unavailable/);
  expect(review.queryByText("Failed refreshes")).toBeNull();
});

it("keeps ordinary review available without the plans endpoint", async () => {
  const { review } = await openQuestion(
    () => new Response(null, { status: 404 }),
  );
  await review.findByText(/Your plans are unavailable/);
  expect(review.queryByRole("textbox")).toBeNull();
  expect(review.getByRole("button", { name: "Reload plans" })).toBeTruthy();
  expect(
    screen.getByRole("button", { name: /Start read-through/ }),
  ).toBeTruthy();
});

async function interruptSave(commit = true) {
  let id: string | undefined;
  const { review, request } = await openQuestion((url, init) => {
    if (init.method === "GET") {
      const plans = id === undefined || !commit ? [] : [{ ...saved, id }];
      return Response.json({ plans });
    }
    id = url.slice(path.length + 1, -span.length);
    throw new Error("Connection closed");
  });
  const question = await review.findByRole("textbox");
  expect(question.getAttribute("maxlength")).toBe("2000");
  fireEvent.change(question, { target: { value: "Failed refreshes" } });
  fireEvent.click(review.getByRole("button", { name: "Revisit" }));
  await review.findByText(/Couldn’t confirm/);
  expect(review.getByDisplayValue("Failed refreshes")).toBeTruthy();
  return { review, request, question };
}

it("recovers an interrupted save without creating a second plan", async () => {
  const { review, request } = await interruptSave();
  fireEvent.click(review.getByRole("button", { name: "Reload plans" }));
  await review.findByRole("group", { name: "Failed refreshes" });
  expect(review.queryByRole("textbox")).toBeNull();
  expect(document.activeElement).toBe(
    review.getByRole("button", { name: "New question" }),
  );
  expect(review.queryByRole("button", { name: "Reload plans" })).toBeNull();
  expect(request).toHaveBeenCalledTimes(3);
});

it("keeps a draft edited after an interrupted save", async () => {
  const { review, question } = await interruptSave();
  fireEvent.change(review.getByRole("combobox"), { target: { value: "" } });
  fireEvent.click(review.getByRole("button", { name: "Reload plans" }));
  await review.findByRole("group", { name: "Failed refreshes" });
  expect(review.getByDisplayValue("Failed refreshes")).toBe(question);
  expect(review.queryByRole("button", { name: "Reload plans" })).toBeNull();
});

it("reuses the question id when reload beats an interrupted write", async () => {
  const { review, request } = await interruptSave(false);
  fireEvent.click(review.getByRole("button", { name: "Reload plans" }));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
  const revisit = review.getByRole("button", { name: "Revisit" });
  await waitFor(() => expect(revisit.hasAttribute("disabled")).toBe(false));
  fireEvent.click(revisit);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(4));
  expect(request.mock.calls[3]?.[0]).toBe(request.mock.calls[1]?.[0]);
});

const PINS = {
  plan: true satisfies Equals<z.output<typeof planSchema>, PrivatePlan>,
  read: true satisfies ReadsWireFields<
    z.output<typeof plansSchema>,
    ReadReviewPlansResponse
  >,
  set: true satisfies ReadsWireFields<
    z.output<typeof setPlanSchema>,
    SetReviewPlanResponse
  >,
  clear: true satisfies Equals<
    z.output<typeof clearPlanSchema>,
    ClearReviewPlanResponse
  >,
};
void PINS;

it("saves the chosen outcome and changes it by version", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const viewer: ViewerState = {
    kind: ViewerStates.SIGNED_IN,
    id: "reader",
    avatarUrl: "",
    operator: false,
  };
  client.setQueryData(buildViewerQueryOptions().queryKey, viewer);
  const result = makeCombinedResult(target, "2026-12-20T12:00:00.000Z");
  const original = { ...placement, target: { kind: "outcome", id: "15:1" } };
  const writes: unknown[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.includes("/combined?")) {
      return Response.json({
        state: "current",
        enabled: true,
        canRequest: false,
        result,
      });
    }
    if (!url.startsWith(path)) {
      return new Response(null, { status: 404 });
    }
    if (init.method === "GET") {
      const plan = {
        ...saved,
        original,
        lastVerified: original,
        wording: undefined,
        choice: "enough-for-now",
      };
      return Response.json({ plans: writes.length ? [plan] : [] });
    }
    if (typeof init.body !== "string") {
      throw new Error("Missing plan body");
    }
    const body = JSON.parse(init.body);
    writes.push(body);
    return Response.json({
      plan: {
        ...saved,
        id: url.slice(path.length + 1, -span.length),
        version: writes.length,
        wording: undefined,
        choice: body.choice,
        original,
        lastVerified: original,
      },
    });
  });
  await mountBriefView(
    {
      repoId: target.repoId,
      combinedScope: { ...target, viewerId: "reader" },
      writes: createSessionWrites(target),
    },
    { queryClient: client },
  );
  const card = within(await screen.findByRole("article", { name: "Refresh" }));
  expect(card.queryByRole("button", { name: "Revisit" })).toBeNull();
  fireEvent.click(
    await card.findByRole("button", { name: "Save for my review" }),
  );
  fireEvent.click(await screen.findByRole("menuitem", { name: "Revisit" }));
  const more = await card.findByRole("button", { name: "Revisit" });
  expect(writes).toEqual([{ target: original.target, choice: "revisit" }]);
  expect(card.queryByRole("button", { name: "Enough for now" })).toBeNull();
  fireEvent.click(more);
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Enough for now" }),
  );
  await waitFor(() => expect(document.activeElement).toBe(more));
  await waitFor(() =>
    expect(writes[1]).toEqual({
      expectedVersion: 1,
      choice: "enough-for-now",
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: /My review/ }));
  const review = within(screen.getByRole("dialog", { name: "My review" }));
  const item = within(await review.findByRole("group", { name: "Refresh" }));
  const revisionDetails = item.getByText("Revision 2");
  fireEvent.click(revisionDetails);
  expect(
    item.getByText("Originally on revision 2 (base → head), 15:1"),
  ).toBeTruthy();
  await waitFor(() =>
    expect(client.isFetching({ queryKey: ["review-plans"] })).toBe(0),
  );
  const button = review.getByRole("button", { name: "Refresh" });
  button.focus();
  fireEvent.click(button);
  expect(document.activeElement).toBe(
    card.getByRole("heading", { name: "Refresh" }),
  );
});

it("creates a fresh plan after a clear loses its reply", async () => {
  const client = createViewerClient();
  const result = makeCombinedResult(target, "2026-12-20T12:00:00.000Z");
  const original = { ...placement, target: { kind: "outcome", id: "15:1" } };
  const plan = { ...saved, original, lastVerified: original };
  let cleared = false;
  const creates: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.includes("/combined?")) {
      return Response.json({
        state: "current",
        enabled: true,
        canRequest: false,
        result,
      });
    }
    if (!url.startsWith(path)) {
      return new Response(null, { status: 404 });
    }
    if (init.method === "GET") {
      return Response.json({ plans: cleared ? [] : [plan] });
    }
    if (init.method === "DELETE") {
      cleared = true;
      throw new Error("Lost clear response");
    }
    const id = url.slice(path.length + 1, -span.length);
    creates.push(id);
    return Response.json({ plan: { ...plan, id } });
  });
  await mountBriefView(
    {
      repoId: target.repoId,
      combinedScope: { ...target, viewerId: "reader" },
      writes: createSessionWrites(target),
    },
    { queryClient: client },
  );
  const card = within(await screen.findByRole("article", { name: "Refresh" }));
  fireEvent.click(await card.findByRole("button", { name: "Revisit" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Clear plan" }));
  fireEvent.click(await card.findByRole("button", { name: "Reload plans" }));
  const save = await card.findByRole("button", { name: "Save for my review" });
  await waitFor(() => expect(save.hasAttribute("aria-disabled")).toBe(false));
  fireEvent.click(save);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Revisit" }));
  await waitFor(() => expect(creates).toHaveLength(1));
  expect(creates[0]).not.toBe(plan.id);
});

it("keeps Product diff on ordinary briefs without an explanation", async () => {
  await mountBriefView({
    brief: { ...briefFixture, productDiff: makeProductDiff() },
  });
  expect(
    await screen.findByRole("button", { name: /Product diff/ }),
  ).toBeTruthy();
});

it("closes private work while leaving the active revision", async () => {
  const { review, view } = await openReview(() =>
    Response.json({ plans: [saved] }),
  );
  await review.findByRole("button", { name: "New question" });
  view.rerender({ revisionPending: true });
  expect(
    screen.getByRole("dialog", { name: "My review" }).closest("[inert]"),
  ).toBeTruthy();
  const opener = screen.getByRole("button", { name: "My review" });
  expect(opener.getAttribute("aria-disabled") === "true").toBe(true);
  fireEvent.click(opener);
  expect(opener.getAttribute("aria-expanded")).toBe("false");
  view.rerender({ revisionPending: false });
  expect(opener.getAttribute("aria-disabled") === "true").toBe(false);
  expect(opener.getAttribute("aria-expanded")).toBe("false");
});
