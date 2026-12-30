// @vitest-environment jsdom
import { Button } from "@web/components/Button";
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeExplanationResult } from "../../test-utils/fixtures";
import { buildExplanationKey } from "../queries";
import { ExplanationPanel } from ".";

const scope = {
  repoId: "7",
  prNumber: 23,
  base: "a".repeat(40),
  head: "b".repeat(40),
  viewerId: "8",
};
const path = "/api/repos/7/pulls/23/explanation";
const span = `?base=${scope.base}&head=${scope.head}`;
const ordinary = { state: "ordinary-only", enabled: true, canRequest: true };
const now = "2026-12-20T12:00:00.000Z";
const result = makeExplanationResult(scope, now);
const current = { ...ordinary, state: "current", result };
const quote = {
  available: true,
  quoteId: "d".repeat(64),
  expiresAt: "2099-12-20T12:00:00.000Z",
  inputTokens: 107,
  maxOutputTokens: 500,
};
const waiting = { state: "waiting", id: "4", startedAt: now, elapsedMs: 3000 };
const EXPLAIN = "Explain this pull request";
const POLL_TIMEOUT = { timeout: 5500 };
const LONGER_THAN_A_POLL_MS = 2500;
const LONG_POLL_TIMEOUT = { timeout: 9000 };
const LONG_TEST_MS = 12_000;

function mountPanel(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) {
    fetch.mockResolvedValueOnce(response);
  }
  vi.stubGlobal("fetch", fetch);
  const client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 1 } },
  });
  const announce = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <ExplanationPanel
        scope={scope}
        announce={announce}
        renderResult={(shown) => <p key={shown.id}>{shown.answer.headline}</p>}
      />
      <Button>Review code</Button>
    </QueryClientProvider>,
  );
  const calls = () =>
    fetch.mock.calls.map(([url, init]) => [
      init?.method ?? "GET",
      typeof url === "string" ? url.replace(span, "").replace(path, "") : url,
    ]);
  return { fetch, client, announce, calls };
}

function stubPanelTop(y: number) {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ y, height: 80 }),
  );
}

async function press(name: string) {
  const button = await screen.findByRole("button", { name });
  button.focus();
  fireEvent.click(button);
  return button;
}

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("shows the current explanation alone and leaves focus in the review", async () => {
  const { calls, announce } = mountPanel(Response.json(current));
  const review = screen.getByRole("button", { name: "Review code" });
  review.focus();
  await screen.findByText("Polling changes.");
  expect(document.activeElement).toBe(review);
  expect(screen.getAllByRole("button")).toEqual([review]);
  expect(calls()).toEqual([["GET", ""]]);
  expect(announce).not.toHaveBeenCalled();
});

it("starts one run from one click, even a doubled one", async () => {
  const { calls, fetch } = mountPanel(
    Response.json(ordinary),
    Response.json(quote),
    Response.json(waiting),
  );
  expect(await screen.findByText(/^One or more runs/)).toBeTruthy();
  const button = await press(EXPLAIN);
  fireEvent.click(button);

  await screen.findByText("Waiting for a free slot…");
  expect(screen.getByText(/^3 s so far/)).toBeTruthy();
  expect(screen.getByTestId("explanation-progress").dataset["tone"]).toBe(
    "brand",
  );
  expect(calls()).toEqual([
    ["GET", ""],
    ["GET", "/estimate"],
    ["POST", "/requests"],
  ]);
  expect(fetch.mock.calls[2]?.[1]?.body).toBe(
    JSON.stringify({ quoteId: quote.quoteId }),
  );
});

it("puts the finished explanation where the wait was and keeps focus there", async () => {
  const { announce, calls } = mountPanel(
    Response.json(ordinary),
    Response.json(quote),
    Response.json(waiting),
    Response.json({ ...waiting, state: "completed" }),
    Response.json(current),
  );
  await press(EXPLAIN);
  const region = screen.getByRole("region", { name: "High-level explanation" });
  expect(document.activeElement).toBe(region);

  await screen.findByText("Polling changes.", {}, POLL_TIMEOUT);
  expect(document.activeElement).toBe(region);
  expect(screen.queryByTestId("explanation-progress")).toBeNull();
  expect(announce.mock.calls).toEqual([["The explanation is ready."]]);
  expect(calls().slice(-2)).toEqual([
    ["GET", "/requests/4"],
    ["GET", ""],
  ]);
});

it("says a refusal in plain words without sending a request", async () => {
  const { calls, announce } = mountPanel(
    Response.json(ordinary),
    Response.json({ available: false, reason: "input-limit" }),
    Response.json(ordinary),
  );
  stubPanelTop(160);
  await press(EXPLAIN);
  const sentence = await screen.findByText(
    "This pull request is too large to explain.",
  );
  expect(sentence.getAttribute("role")).toBe("status");
  expect(announce).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  expect(calls().filter(([method]) => method === "POST")).toEqual([]);
});

it("tells a scrolled-on reader of a failure and starts again", async () => {
  const failed = { ...waiting, state: "failed", reason: "validation" };
  const { calls, announce } = mountPanel(
    Response.json(ordinary),
    Response.json(quote),
    Response.json(waiting),
    Response.json(failed),
    Response.json({ ...ordinary, attempt: failed }),
    Response.json(quote),
    Response.json({ ...waiting, id: "5" }),
  );
  await press(EXPLAIN);
  stubPanelTop(-900);
  const sentence =
    "The answer couldn’t be checked against the code, so it wasn’t kept.";
  await screen.findByText(sentence, {}, POLL_TIMEOUT);
  expect(screen.queryByTestId("explanation-progress")).toBeNull();
  expect(screen.queryByText(/validation/)).toBeNull();
  expect(announce.mock.calls).toEqual([[sentence]]);

  await press("Try again");
  await screen.findByText("Waiting for a free slot…");
  const posts = calls().filter(([method]) => method === "POST");
  expect(posts).toHaveLength(2);
});

const LOST =
  "Lost track of this run. Trying again picks it up if it’s still going.";
const overdue = { ...waiting, state: "validating", elapsedMs: 4_800_000 };

it("starts a new run after one that ended partway", async () => {
  const uncertain = { ...waiting, state: "uncertain", reason: "provider" };
  const { calls } = mountPanel(
    Response.json({ ...ordinary, attempt: uncertain }),
    Response.json(quote),
    Response.json({ ...waiting, id: "5", disposition: "queued" }),
  );
  await screen.findByText("The AI provider didn’t return an answer.");
  await press("Try again");
  await screen.findByText("Waiting for a free slot…");
  expect(calls().at(-1)).toEqual(["POST", "/requests"]);
});

const OFF = "Explanations were turned off for this repository.";
const turnedOff = {
  state: "disabled",
  enabled: false,
  canRequest: false,
};

function refuse(): Response {
  return Response.json({ code: "not-found" }, { status: 404 });
}

it("says explanations were turned off during a run started elsewhere", async () => {
  const { announce } = mountPanel(
    Response.json({ ...ordinary, attempt: waiting }),
    refuse(),
    refuse(),
    refuse(),
    Response.json(turnedOff),
  );
  stubPanelTop(-900);
  await screen.findByText(OFF, {}, POLL_TIMEOUT);
  expect(announce.mock.calls).toEqual([[OFF]]);
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

it("says explanations were turned off during a run started here", async () => {
  mountPanel(
    Response.json(ordinary),
    Response.json(quote),
    Response.json(waiting),
    refuse(),
    refuse(),
    refuse(),
    Response.json(turnedOff),
  );
  await press(EXPLAIN);
  await screen.findByText("Waiting for a free slot…");
  await screen.findByText(OFF, {}, POLL_TIMEOUT);
  expect(screen.queryByText(/no longer have access/)).toBeNull();
});

it("says explanations are off when that is the whole instance", async () => {
  mountPanel(Response.json({ ...turnedOff, offForInstance: true }));
  expect(await screen.findByTestId("explanations-off")).toBeTruthy();
  expect(screen.queryByRole("region")).toBeNull();
});

it("says nothing when only this repository goes without", async () => {
  const { client } = mountPanel(Response.json(turnedOff));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.queryByTestId("explanations-off")).toBeNull();
});

it("says access was lost when the pull request is out of reach too", async () => {
  const { announce } = mountPanel(
    Response.json({ ...ordinary, attempt: waiting }),
    refuse(),
    refuse(),
    refuse(),
    refuse(),
  );
  stubPanelTop(-900);
  const sentence = "You no longer have access to this explanation.";
  await screen.findByText(sentence, {}, POLL_TIMEOUT);
  expect(announce.mock.calls).toEqual([[sentence]]);
});

it("says the settings changed when a save stopped the run", async () => {
  const stopped = { ...waiting, state: "failed", reason: "settings-changed" };
  mountPanel(Response.json({ ...ordinary, attempt: stopped }));
  const sentence = await screen.findByText(
    "The settings on this server changed before the explanation started, so it was stopped.",
  );
  expect(sentence).toBeTruthy();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
});

it("picks a lost run up again when it is still going", async () => {
  const outage = () => Response.json({}, { status: 503 });
  mountPanel(
    Response.json({ ...ordinary, attempt: waiting }),
    outage(),
    outage(),
    outage(),
    Response.json(quote),
    Response.json({ ...waiting, state: "validating", disposition: "joined" }),
  );
  await screen.findByText(LOST, {}, POLL_TIMEOUT);
  await press("Try again");
  await screen.findByText("Checking it against the code…");
  expect(screen.queryByText(LOST)).toBeNull();
});

it("opens the explanation a lost run had finished", async () => {
  mountPanel(
    Response.json({ ...ordinary, attempt: overdue }),
    Response.json(quote),
    Response.json({ ...waiting, state: "completed", disposition: "reused" }),
    Response.json(current),
  );
  await screen.findByText(LOST);
  await press("Try again");
  await screen.findByText("Polling changes.");
  expect(screen.queryByText(LOST)).toBeNull();
});

it("says why a lost run could not be asked for again", async () => {
  mountPanel(
    Response.json({ ...ordinary, attempt: overdue }),
    Response.json({ available: false, reason: "subscription-unavailable" }),
    Response.json({ ...ordinary, attempt: overdue }),
  );
  await screen.findByText(LOST);
  await press("Try again");
  await screen.findByText(
    "Explanations need to be set up on this server first.",
  );
  expect(screen.queryByText(LOST)).toBeNull();
});

it("follows the run a lost reply had started", async () => {
  const { calls } = mountPanel(
    Response.json(ordinary),
    Response.json(quote),
    Response.json({}, { status: 503 }),
    Response.json({ ...ordinary, attempt: waiting }),
  );
  await press(EXPLAIN);
  await screen.findByText("Waiting for a free slot…");
  expect(calls()).toHaveLength(4);
});

it("never says nothing happened when the start is unconfirmed", async () => {
  mountPanel(
    Response.json(ordinary),
    Response.json(quote),
    Response.json({ code: "hidden-details" }, { status: 503 }),
    Response.json(ordinary),
  );
  await press(EXPLAIN);
  await screen.findByText(/Couldn’t confirm that it started/);
  expect(screen.queryByText(/hidden-details/)).toBeNull();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
});

it("shows an automatic run and its answer without a click", async () => {
  const { calls, announce } = mountPanel(
    Response.json({ ...ordinary, awaitsAutomatic: true }),
    Response.json({ ...ordinary, attempt: waiting }),
    Response.json({ ...waiting, state: "completed" }),
    Response.json(current),
  );
  await screen.findByRole("button", { name: EXPLAIN });
  await screen.findByText("Waiting for a free slot…", {}, POLL_TIMEOUT);
  expect(screen.queryByRole("button", { name: EXPLAIN })).toBeNull();

  await screen.findByText("Polling changes.", {}, POLL_TIMEOUT);
  expect(screen.queryByTestId("explanation-progress")).toBeNull();
  expect(announce.mock.calls).toEqual([["The explanation is ready."]]);
  expect(calls()).toEqual([
    ["GET", ""],
    ["GET", ""],
    ["GET", "/requests/4"],
    ["GET", ""],
  ]);
});

it("reads the view once when no automatic run is due", async () => {
  const { calls } = mountPanel(Response.json(ordinary));
  await screen.findByRole("button", { name: EXPLAIN });
  await new Promise((resolve) => setTimeout(resolve, LONGER_THAN_A_POLL_MS));
  expect(calls()).toEqual([["GET", ""]]);
});

it("offers a retry for a run that failed while the tab was hidden", async () => {
  const running = { ...ordinary, attempt: waiting };
  const failed = {
    ...ordinary,
    attempt: { ...waiting, state: "failed", reason: "validation" },
  };
  const { client } = mountPanel(Response.json(running), Response.json(failed));
  await screen.findByTestId("explanation-progress");
  const queryKey = buildExplanationKey(scope);
  await act(() => client.refetchQueries({ queryKey }));
  await screen.findByRole("button", { name: "Try again" });
  expect(screen.queryByTestId("explanation-progress")).toBeNull();
});

it("picks up a run someone else started", async () => {
  const running = { ...waiting, state: "validating" };
  mountPanel(
    Response.json({ ...ordinary, canRequest: false, attempt: running }),
  );
  await screen.findByText("Checking it against the code…");
  const loader = screen.getByTestId("explanation-progress");
  expect(loader.getAttribute("aria-hidden")).toBe("true");
});

const { answer, id, ...details } = result;
const previous = { ...details, current: false };

it("asks for the newest saved explanation when the view lacks it", async () => {
  const { calls } = mountPanel(
    Response.json({ ...ordinary, state: "historical" }),
    Response.json({ results: [{ ...previous, id }] }),
    Response.json({ ...previous, answer, resultId: id }),
  );
  await screen.findByText("Polling changes.");
  expect(screen.getByText("This explanation may be out of date.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Explain again" })).toBeTruthy();
  expect(calls()).toEqual([
    ["GET", ""],
    ["GET", "/history"],
    ["GET", `/${id}/evidence`],
  ]);
});

it("shows a run that finished out of date as outdated, not failed", async () => {
  const finished = { ...waiting, state: "completed" };
  mountPanel(
    Response.json(ordinary),
    Response.json(quote),
    Response.json(waiting),
    Response.json(finished),
    Response.json({ ...ordinary, state: "historical", attempt: finished }),
    Response.json({ results: [{ ...previous, id }] }),
    Response.json({ ...previous, answer, resultId: id }),
  );
  await press(EXPLAIN);
  await screen.findByText("Polling changes.", {}, POLL_TIMEOUT);
  expect(screen.getByText("This explanation may be out of date.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Explain again" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

it("only says an explanation is out of date to someone who cannot ask", async () => {
  mountPanel(
    Response.json({ ...ordinary, state: "historical", canRequest: false }),
    Response.json({ results: [{ ...previous, id }] }),
    Response.json({ ...previous, answer, resultId: id }),
  );
  await screen.findByText("This explanation may be out of date.");
  expect(screen.getAllByRole("button")).toHaveLength(1);
});

it.each([
  ["a denied reader", 403, {}],
  ["a repository with it off", 200, { ...current, enabled: false }],
  ["a disabled view", 200, { ...ordinary, state: "disabled", enabled: false }],
  ["an unknown state", 200, { ...ordinary, state: "other" }],
  [
    "a malformed answer",
    200,
    { ...current, result: { ...result, answer: {} } },
  ],
  ["a reader who cannot ask", 200, { ...ordinary, canRequest: false }],
] as const)("shows nothing for %s", async (_case, status, body) => {
  const { client } = mountPanel(Response.json(body, { status }));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.getAllByRole("button")).toHaveLength(1);
  expect(screen.queryByRole("region")).toBeNull();
});

function drop(): Response {
  return Response.json({}, { status: 503 });
}

const READ_ATTEMPTS = 3;
function dropWholeRead(): Response[] {
  return Array.from({ length: READ_ATTEMPTS }, drop);
}

/** Query updates reach the page on a timer, after the read itself has settled. */
async function refetchAll(client: QueryClient) {
  await act(async () => {
    await client.invalidateQueries();
    await new Promise((resolve) => setTimeout(resolve));
  });
}

it("keeps the text through an outage and withdraws it on a refusal", async () => {
  const { client } = mountPanel(
    Response.json(current),
    ...dropWholeRead(),
    refuse(),
    drop(),
    Response.json(current),
  );
  await screen.findByText("Polling changes.");
  await refetchAll(client);
  expect(screen.getByText("Polling changes.")).toBeTruthy();

  await refetchAll(client);
  expect(screen.queryByText("Polling changes.")).toBeNull();
  await refetchAll(client);
  expect(screen.queryByText("Polling changes.")).toBeNull();

  await refetchAll(client);
  expect(await screen.findByText("Polling changes.")).toBeTruthy();
});

it("asks again when the first read of the page fails", async () => {
  const { calls } = mountPanel(drop(), Response.json(current));
  await screen.findByText("Polling changes.");
  expect(calls()).toHaveLength(2);
});

it(
  "keeps waiting for an automatic run through an outage",
  async () => {
    mountPanel(
      Response.json({ ...ordinary, awaitsAutomatic: true }),
      ...dropWholeRead(),
      Response.json({ ...ordinary, attempt: waiting }),
    );
    await screen.findByRole("button", { name: EXPLAIN });
    const wait = "Waiting for a free slot…";
    expect(await screen.findByText(wait, {}, LONG_POLL_TIMEOUT)).toBeTruthy();
  },
  LONG_TEST_MS,
);

it("does not call a finished run failed when its text cannot be read", async () => {
  const running = { ...ordinary, attempt: waiting };
  const finished = { ...waiting, state: "completed" };
  const { client } = mountPanel(
    Response.json(running),
    Response.json(finished),
    ...dropWholeRead(),
    Response.json(current),
  );
  await screen.findByText(LOST, {}, POLL_TIMEOUT);
  expect(screen.queryByText(/could not be found|unavailable/)).toBeNull();
  await act(() =>
    client.refetchQueries({ queryKey: buildExplanationKey(scope) }),
  );
  await screen.findByText("Polling changes.");
});

it("follows a newer shared run after the reader's own try failed", async () => {
  const failed = { ...waiting, state: "failed", reason: "validation" };
  const newer = { ...waiting, id: "6", startedAt: "2026-12-20T12:05:00.000Z" };
  const { client } = mountPanel(
    Response.json(ordinary),
    Response.json(quote),
    Response.json(waiting),
    Response.json(failed),
    Response.json({ ...ordinary, attempt: failed }),
    Response.json({ ...ordinary, attempt: newer }),
  );
  await press(EXPLAIN);
  await screen.findByRole("button", { name: "Try again" }, POLL_TIMEOUT);
  await act(() =>
    client.refetchQueries({ queryKey: buildExplanationKey(scope) }),
  );
  await screen.findByText("Waiting for a free slot…");
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

it.each([
  ["is written", waiting],
  ["has failed", { ...waiting, state: "failed", reason: "validation" }],
])(
  "says the text may be out of date while a new one %s",
  async (_c, attempt) => {
    mountPanel(
      Response.json({ ...ordinary, state: "historical", attempt }),
      Response.json({ results: [{ ...previous, id }] }),
      Response.json({ ...previous, answer, resultId: id }),
    );
    await screen.findByText("Polling changes.");
    expect(
      screen.getByText("This explanation may be out of date."),
    ).toBeTruthy();
  },
);

describe("an outdated explanation that comes with the view", () => {
  const historical = { ...ordinary, state: "historical" };
  const outdated = {
    ...historical,
    outdatedResult: { ...result, current: false },
  };
  const newer = {
    ...historical,
    outdatedResult: {
      ...outdated.outdatedResult,
      id: "16",
      answer: { ...answer, headline: "Polling stops." },
    },
  };
  const NOTE = "This explanation may be out of date.";

  async function returnToPage() {
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
  }

  it("shows from the one read, with a way to replace it", async () => {
    const { calls, client } = mountPanel(Response.json(outdated));
    await screen.findByText("Polling changes.");
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Explain again" })).toBeTruthy();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(calls()).toEqual([["GET", ""]]);
  });

  it.each([
    ["a newer one is saved", newer, NOTE],
    ["it is current again", current, undefined],
    ["the server takes access away", undefined, undefined],
  ])("changes on return to the page when %s", async (_case, body, note) => {
    const answered = body
      ? Response.json(body)
      : new Response("{}", { status: 404 });
    const { calls } = mountPanel(Response.json(outdated), answered);
    await screen.findByText("Polling changes.");
    await returnToPage();

    await waitFor(() => expect(calls()).toHaveLength(2));
    const headline = body === newer ? "Polling stops." : undefined;
    await waitFor(() =>
      expect(screen.queryByText(NOTE)?.textContent).toBe(note),
    );
    const shown = screen.queryByText(/^Polling/)?.textContent;
    expect(shown).toBe(body === current ? "Polling changes." : headline);
  });

  it("gives way to the reader's own run, outdated by a push", async () => {
    const finished = { ...waiting, state: "completed" };
    const { calls } = mountPanel(
      Response.json(outdated),
      Response.json(quote),
      Response.json(waiting),
      Response.json(finished),
      Response.json({ ...newer, attempt: finished }),
    );
    await press("Explain again");
    await screen.findByText("Polling stops.", {}, POLL_TIMEOUT);
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(calls().at(-1)).toEqual(["GET", ""]);
  });
});
