// @vitest-environment jsdom
import { Button } from "@web/components/Button";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { CombinedResult } from "contract";
import { CombinedPanel } from ".";

const scope = {
  repoId: "7",
  prNumber: 23,
  base: "a".repeat(40),
  head: "b".repeat(40),
  viewerId: "8",
};
const path = "/api/repos/7/pulls/23/combined";
const span = `?base=${scope.base}&head=${scope.head}`;
const ordinary = { state: "ordinary-only", enabled: true, canRequest: true };
const now = "2026-12-20T12:00:00.000Z";
const result: CombinedResult = {
  current: true,
  id: "15",
  baseSha: scope.base,
  headSha: scope.head,
  mergeBaseSha: scope.base,
  headIndex: 2,
  generatedAt: now,
  provider: "openai",
  model: "astra",
  effort: "medium",
  briefDigest: "b",
  packetDigest: "p",
  configurationDigest: "c",
  promptDigest: "q",
  filterDigest: "f",
  sources: [
    { kind: "request", reference: "request", version: "1", observedAt: now },
  ],
  answer: {
    lead: "Polling changes.",
    outcomes: [
      {
        id: "1",
        title: "Refresh",
        explanation: "Poll sooner.",
        related: [],
        gaps: [],
        first: {
          path: "refresh.ts",
          ref: scope.head,
          side: "new",
          kind: "code",
          hunk: 0,
          startId: 1,
          endId: 1,
          startLine: 4,
          endLine: 4,
          lines: ["poll();"],
        },
      },
    ],
  },
};
const current = { ...ordinary, state: "current", result };

function mountPanel(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) {
    fetch.mockResolvedValueOnce(response);
  }
  vi.stubGlobal("fetch", fetch);
  const client = new QueryClient();
  function showPanel(viewerId = scope.viewerId, resultId?: string) {
    const target = { ...scope, viewerId };
    return (
      <QueryClientProvider client={client}>
        <CombinedPanel
          scope={target}
          resultId={resultId}
          renderResult={(selected) => <p>{selected.answer.lead}</p>}
        />
        <Button>Review code</Button>
      </QueryClientProvider>
    );
  }
  const view = render(showPanel());
  return {
    fetch,
    client,
    change: (viewer: string, id?: string) =>
      view.rerender(showPanel(viewer, id)),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it("reads one revision without moving focus from review", async () => {
  const { fetch } = mountPanel(Response.json(current));
  const review = screen.getByRole("button", { name: "Review code" });
  review.focus();
  await screen.findByText("Polling changes.");
  expect(document.activeElement).toBe(review);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(
    path + span,
    expect.objectContaining({ method: "GET" }),
  );
});

async function activate(label: string) {
  const button = await screen.findByRole("button", { name: label });
  button.focus();
  fireEvent.click(button);
  return button;
}

const historical = { ...ordinary, state: "historical", canRequest: false };
const { answer, id, ...details } = result;
const previous = { ...details, current: false };
const evidence = { ...previous, answer, resultId: id };

it("labels the selected historical evidence with its revision", async () => {
  const history = { results: [{ ...previous, id }] };
  const { fetch } = mountPanel(
    Response.json(historical),
    Response.json(history),
    Response.json(evidence),
  );
  await activate("Saved explanations");
  await activate("Revision 2 · #15");
  await screen.findByText("Polling changes.");
  expect(
    screen.getByText(/Historical explanation for revision 2/),
  ).toBeTruthy();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    path + span,
    path + "/history" + span,
    path + "/15/evidence" + span,
  ]);
});

it.each([
  ["older server", 404, {}],
  ["denied", 403, {}],
  ["disabled", 200, { ...current, enabled: false }],
  ["unsupported", 200, { ...ordinary, state: "other" }],
  ["mismatched", 200, { ...current, result: { ...result, baseSha: "other" } }],
  ["malformed", 200, { ...current, result: { ...result, answer: {} } }],
] as const)(
  "keeps ordinary review available with a %s response",
  async (_reason, status, body) => {
    const { client, fetch } = mountPanel(Response.json(body, { status }));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByText("Polling changes.")).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);

it("drops a cached answer on access loss", async () => {
  const { change, client } = mountPanel(
    Response.json(current),
    Response.json({}, { status: 403 }),
    Response.json(ordinary),
  );
  await screen.findByText("Polling changes.");
  await client.invalidateQueries();
  await waitFor(() =>
    expect(screen.queryByText("Polling changes.")).toBeNull(),
  );
  change("21");
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.queryByText("Polling changes.")).toBeNull();
});

it("refuses a mismatched result ID on explicit selection", async () => {
  const { change } = mountPanel(
    Response.json(current),
    Response.json(evidence),
  );
  await screen.findByText("Polling changes.");
  change(scope.viewerId, "25");
  await screen.findByText("This saved explanation is unavailable.");
  expect(screen.queryByText("Polling changes.")).toBeNull();
});
