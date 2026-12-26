// @vitest-environment jsdom
import { Button } from "@web/components/Button";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { makeCombinedResult } from "../../test-utils/fixtures";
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
const result = makeCombinedResult(scope, now);
const current = { ...ordinary, state: "current", result };

function mountPanel(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) {
    fetch.mockResolvedValueOnce(response);
  }
  vi.stubGlobal("fetch", fetch);
  const client = new QueryClient();
  const announce = vi.fn();
  function showPanel(
    viewerId = scope.viewerId,
    resultId?: string,
    operator = false,
  ) {
    const target = { ...scope, viewerId };
    return (
      <QueryClientProvider client={client}>
        <CombinedPanel
          operator={operator}
          scope={target}
          resultId={resultId}
          announce={announce}
          renderResult={(selected) => (
            <p key={selected.id}>{selected.answer.lead}</p>
          )}
        />
        <Button>Review code</Button>
      </QueryClientProvider>
    );
  }
  const view = render(showPanel());
  return {
    fetch,
    client,
    announce,
    asOperator: () => view.rerender(showPanel(scope.viewerId, undefined, true)),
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

const quote = {
  available: true,
  quoteId: "d".repeat(64),
  expiresAt: "2099-12-20T12:00:00.000Z",
  inputTokens: 107,
  maxOutputTokens: 500,
  reservedMicros: 260,
};
const waiting = { state: "waiting", id: "4", startedAt: now, elapsedMs: 3000 };

async function activate(label: string) {
  const button = await screen.findByRole("button", { name: label });
  button.focus();
  fireEvent.click(button);
  return button;
}

it("discloses the recipient and CLI limits on a priced subscription", async () => {
  const route = {
    provider: "claude-code",
    model: "sonnet[1m]",
    effort: "high",
  };
  const { fetch } = mountPanel(
    Response.json(ordinary),
    Response.json({ ...quote, route }),
  );
  await activate("Check cost and limits");
  const button = await screen.findByRole("button", {
    name: "Request explanation",
  });
  const description = document.getElementById(
    button.getAttribute("aria-describedby") ?? "",
  );
  expect(description?.textContent).toContain("Estimated reservation");
  expect(description?.textContent).toContain("any configured daily limits");
  expect(description?.textContent).toContain("Claude Code");
  expect(description?.textContent).toContain("sonnet[1m]");
  expect(description?.textContent).toContain("high");
  expect(description?.textContent).toMatch(
    /one command.*internal retries.*token usage may vary/i,
  );
  expect(description?.textContent).not.toContain("Up to");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("identifies a direct provider and model without CLI warnings", async () => {
  const route = {
    provider: "openrouter",
    model: "vendor/model:free",
    effort: "low",
  };
  mountPanel(Response.json(ordinary), Response.json({ ...quote, route }));
  await activate("Check cost and limits");
  await screen.findByText(
    /OpenRouter receives the full comparison.*vendor\/model:free.*low/,
  );
  expect(screen.queryByText(/internal retries/i)).toBeNull();
  expect(screen.queryByText(/OpenAI/)).toBeNull();
});

it("shows a newer provider and effort as supplied by the estimate", async () => {
  const route = {
    provider: "future-provider",
    model: "model:1",
    effort: "max",
  };
  mountPanel(Response.json(ordinary), Response.json({ ...quote, route }));
  await activate("Check cost and limits");
  const recipient = await screen.findByText(/future-provider receives/);
  expect(recipient.textContent).toContain("model:1 with max effort");
});

it("explains a refused subscription without offering confirmation", async () => {
  mountPanel(
    Response.json(ordinary),
    Response.json({ available: false, reason: "subscription-unavailable" }),
  );
  await activate("Check cost and limits");
  await screen.findByText(/subscription is unavailable/i);
  expect(
    screen.queryByRole("button", { name: "Request explanation" }),
  ).toBeNull();
});

it("confirms the estimate once on double activation", async () => {
  const { fetch } = mountPanel(
    Response.json(ordinary),
    Response.json(quote),
    Response.json(waiting),
  );
  await activate("Check cost and limits");
  await screen.findByText(/107 input tokens.*500 output tokens/);
  expect(screen.getByText(/0.00026/)).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1]?.[0]).toBe(path + "/estimate" + span);
  const submit = await activate("Request explanation");
  fireEvent.click(submit);
  await screen.findByText(/Queued/);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch).toHaveBeenCalledWith(
    path + "/requests" + span,
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ quoteId: quote.quoteId }),
    }),
  );
});

it("shows elapsed time and waits for a deliberate open", async () => {
  const done = { ...waiting, state: "completed" };
  const { fetch } = mountPanel(
    Response.json(ordinary),
    Response.json(quote),
    Response.json(waiting),
    Response.json(done),
    Response.json(current),
  );
  await activate("Check cost and limits");
  const submit = await activate("Request explanation");
  await screen.findByText(/Queued.*3 s/);
  expect(screen.getByTestId("explanation-progress").dataset["tone"]).toBe(
    "brand",
  );
  await screen.findByText("Open explanation", {}, { timeout: 5500 });
  expect(screen.queryByTestId("explanation-progress")).toBeNull();
  expect(document.activeElement).toBe(submit);
  expect(screen.queryByText("Polling changes.")).toBeNull();
  expect(fetch.mock.calls[3]?.[0]).toBe(path + "/requests/4" + span);
  await activate("Open explanation");
  await screen.findByText("Polling changes.");
  expect(fetch).toHaveBeenCalledTimes(5);
});

it("keeps the existing answer when updates are disabled", async () => {
  const { fetch } = mountPanel(
    Response.json(current),
    Response.json({ available: false, reason: "disabled" }),
  );
  await activate("Check cost and limits");
  await screen.findByText("Updates are disabled for this pull request.");
  expect(screen.getByText("Polling changes.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Request update" })).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([
  [403, "You no longer have access to this explanation."],
  [
    409,
    "This revision has changed. Open the latest brief to request an explanation.",
  ],
  [
    503,
    "The request may have started. Check for an explanation before trying again.",
  ],
] as const)(
  "announces a %i refusal without replaying the request",
  async (code, message) => {
    const { fetch, announce } = mountPanel(
      Response.json(current),
      Response.json(quote),
      Response.json({ code: "hidden-details" }, { status: code }),
    );
    await activate("Check cost and limits");
    await activate("Request update");
    await screen.findByText(message);
    expect(announce).toHaveBeenCalledWith(message);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(screen.queryByText("hidden-details")).toBeNull();
    expect(!!screen.queryByText("Polling changes.")).toBe(code !== 403);
  },
);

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

it("pauses a long wait and checks the same attempt manually", async () => {
  const slow = { ...waiting, elapsedMs: 120_000 };
  const { fetch } = mountPanel(
    Response.json({ ...ordinary, attempt: slow }),
    Response.json({ ...slow, state: "uncertain" }),
  );
  await screen.findByText(/Automatic checks paused/);
  expect(screen.queryByTestId("explanation-progress")).toBeNull();
  await activate("Check status");
  await screen.findByText(/may have incurred a charge/);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    path + span,
    path + "/requests/4" + span,
  ]);
});

it("rechecks expired quotes and makes an unknown price explicit", async () => {
  const expired = { ...quote, expiresAt: "2001-01-01T00:00:00Z" };
  const { fetch } = mountPanel(
    Response.json(ordinary),
    Response.json(expired),
    Response.json({ ...quote, reservedMicros: undefined }),
  );
  await activate("Check cost and limits");
  await screen.findByText(/estimate expired/);
  expect(screen.queryByText("Request explanation")).toBeNull();
  await activate("Check cost and limits");
  await screen.findByText(/Subscription price unknown/);
  expect(screen.getByText(/doesn’t identify the provider/)).toBeDefined();
  expect(fetch).toHaveBeenCalledTimes(3);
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
  await screen.findByText("Check cost and limits");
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

it("keeps the selected answer until the new one is opened", async () => {
  const newer = {
    ...result,
    id: "30",
    answer: { ...answer, lead: "Polling restored." },
  };
  const { client } = mountPanel(
    Response.json(current),
    Response.json({ ...current, result: newer }),
    Response.json(evidence),
  );
  await screen.findByText("Polling changes.");
  await client.invalidateQueries();
  await screen.findByText(/Historical explanation/);
  expect(screen.queryByText("Polling restored.")).toBeNull();
  await activate("Show current explanation");
  await screen.findByText("Polling restored.");
});

it("requires a fresh quote and another confirmation after a failed run", async () => {
  const failed = { ...waiting, state: "failed", reason: "validation" };
  const { fetch } = mountPanel(
    Response.json(ordinary),
    Response.json(quote),
    Response.json(failed),
    Response.json(quote),
  );
  await activate("Check cost and limits");
  await activate("Request explanation");
  const review = await screen.findByRole("button", {
    name: "Review cost and limits",
    description: /couldn’t verify the answer against the diff/i,
  });
  expect(document.activeElement).toBe(review);
  expect(screen.queryByTestId("explanation-progress")).toBeNull();
  expect(
    screen.getByTestId("explanation-failure").getAttribute("aria-hidden"),
  ).toBe("true");
  expect(screen.getByRole("status").textContent).toContain(
    "You can still review the code.",
  );
  expect(fetch).toHaveBeenCalledTimes(3);
  fireEvent.click(review);
  await screen.findByRole("button", { name: "Request explanation" });
  const heading = screen.getByRole("heading", {
    name: "High-level explanation",
  });
  expect(document.activeElement).toBe(heading);
  expect(fetch.mock.calls[3]?.[0]).toBe(path + "/estimate" + span);
  const posts = fetch.mock.calls.filter(([, init]) => init?.method === "POST");
  expect(posts).toHaveLength(1);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it.each([
  [
    "unavailable",
    "The evidence needed to verify the explanation is no longer available.",
  ],
  ["provider", "The provider request didn’t produce a usable explanation."],
  ["timeout", "The request timed out before the explanation was ready."],
  ["internal-details", "The explanation couldn’t be generated."],
  [undefined, "The explanation couldn’t be generated."],
] as const)(
  "explains a failed attempt safely for reason %s",
  async (reason, message) => {
    const attempt = { ...waiting, state: "failed", reason };
    const { fetch } = mountPanel(
      Response.json({ ...current, attempt, canRequest: false }),
    );
    const failure = await screen.findByTestId("explanation-failure");
    expect(failure.getAttribute("focusable")).toBe("false");
    expect(screen.getByRole("status").textContent).toContain(message);
    expect(screen.queryByText(/internal-details|charge/i)).toBeNull();
    expect(screen.getByText("Polling changes.")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /cost and limits/i }),
    ).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
  },
);

it("retires the completion prompt once the new result is open", async () => {
  const { fetch } = mountPanel(
    Response.json(ordinary),
    Response.json(quote),
    Response.json({ ...waiting, state: "completed" }),
    Response.json(current),
  );
  await activate("Check cost and limits");
  await activate("Request explanation");
  await activate("Open explanation");
  await screen.findByText("Polling changes.");
  expect(screen.queryByText("Open explanation")).toBeNull();
  expect(screen.queryByText("Request update")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("withholds the answer on access loss during a status check", async () => {
  const { fetch } = mountPanel(
    Response.json({ ...current, attempt: waiting }),
    Response.json({}, { status: 403 }),
  );
  await screen.findByText("Polling changes.");
  await activate("Check status");
  await screen.findByText(/no longer have access/);
  expect(screen.queryByText("Polling changes.")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("recovers a lost status response with the same attempt ID", async () => {
  const { fetch } = mountPanel(
    Response.json({ ...ordinary, attempt: waiting }),
    Response.json({}, { status: 503 }),
    Response.json({ ...waiting, state: "completed" }),
  );
  await activate("Check status");
  await screen.findByText(/confirm the request status/);
  await activate("Check status");
  await screen.findByText("Open explanation");
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    path + span,
    path + "/requests/4" + span,
    path + "/requests/4" + span,
  ]);
});

it("never uses the previous answer to confirm an uncertain update", async () => {
  const { fetch } = mountPanel(
    Response.json(current),
    Response.json(quote),
    Response.json({}, { status: 503 }),
    Response.json(current),
  );
  await activate("Check cost and limits");
  await activate("Request update");
  await activate("Check for explanation");
  await screen.findByText(/couldn’t verify a new explanation/i);
  expect(screen.getByText("Polling changes.")).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("reads unchanged callers and the exact range only on demand", async () => {
  const use = { ref: scope.head, path: "src/Brief.tsx", from: 5, to: 5 };
  const before = { ...use, ref: scope.base, path: "src/time.ts", value: 30000 };
  const after = { ...before, ref: scope.head, value: 10000 };
  const callers = [{ symbol: "POLL_MS", before, after, use }];
  const relatedCode = { callers, gaps: ["truncated"] };
  const { fetch } = mountPanel(
    Response.json(current),
    Response.json({ ...result, resultId: result.id, relatedCode }),
    Response.json({ ...use, lines: ["run(POLL_MS);"], totalLines: 5 }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Related code" }));
  const jump = await screen.findByRole("button", { name: /src\/Brief.tsx/ });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1]?.[0]).toBe(
    path + "/15/evidence" + span + "&related=1",
  );
  expect(screen.getByText(/Only part of the repository/)).toBeTruthy();
  fireEvent.click(jump);
  expect(await screen.findByText("run(POLL_MS);")).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("withholds caller ranges returned for another revision", async () => {
  const use = { ref: scope.base, path: "old.ts", from: 1, to: 1 };
  const value = { ...use, value: 1 };
  const relatedCode = {
    callers: [{ symbol: "POLL", before: value, after: value, use }],
    gaps: [],
  };
  const { fetch } = mountPanel(
    Response.json(current),
    Response.json({ ...result, resultId: result.id, relatedCode }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Related code" }));
  expect(await screen.findByText("Related code is unavailable.")).toBeTruthy();
  expect(screen.queryByText(/old.ts/)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("explains disabled generation only to the operator", async () => {
  const { client, fetch, asOperator } = mountPanel(
    Response.json({ state: "disabled", enabled: false, canRequest: false }),
  );
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.queryByText(/High-level explanations are off/)).toBeNull();
  asOperator();
  expect(
    await screen.findByText(
      /High-level explanations are off for this repository/,
    ),
  ).toBeTruthy();
  expect(fetch).toHaveBeenCalledOnce();
});

it.each(["dispatching", "validating"])(
  "shows the animated mark while %s",
  async (state) => {
    mountPanel(Response.json({ ...ordinary, attempt: { ...waiting, state } }));
    const loader = await screen.findByTestId("explanation-progress");
    expect(loader.getAttribute("aria-hidden")).toBe("true");
    expect(loader.dataset["size"]).toBe("lg");
    expect(loader.querySelectorAll("svg")).toHaveLength(4);
    expect(screen.getByRole("button", { name: "Review code" })).toBeTruthy();
  },
);
