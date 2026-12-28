// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createI18n } from "i18n";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as ApiFetchModule from "../../../../../data/apiFetch";

vi.mock("../../../../../data/apiFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiFetchModule>();
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../../../../data/apiFetch";
import { I18nProvider } from "../../../../../i18n/I18nProvider";
import { makeAnyGroup, UnmetFixtures } from "@web/test/unmet-conditions";
import { renderStageInRouter } from "@web/test/router";
import { answerApiFetch, stubQueryClient } from "../../../test-utils";
import { HeldCard, type HeldCardProps } from ".";

const apiFetchMock = vi.mocked(apiFetch);
const { t } = createI18n();
const GENERATE = t("pulls.held.generate.action");
const META_KEY = ["pr-meta", "424242", 7];
const EVERY_PUSH = "Generate on every push";
const MORE = t("pulls.held.generate.more");
const HINT =
  "Generates this push now and every later one, whatever its conditions.";

const BASE_PROPS: HeldCardProps = {
  repoId: "424242",
  prNumber: 7,
  unmetConditions: [
    UnmetFixtures.READY_FOR_REVIEW,
    UnmetFixtures.CI_RUNNING,
    makeAnyGroup(UnmetFixtures.BOT_NOT_APPROVED, UnmetFixtures.SIZE_OVER),
  ],
  unmetConditionsPartial: false,
  onAnnounce: () => undefined,
  viewerCanPush: true,
  appInstalled: true,
  prState: "open",
  generateEveryPush: false,
};

function makeCard(overrides: Partial<HeldCardProps>, client: QueryClient) {
  return (
    <QueryClientProvider client={client}>
      <I18nProvider>
        <HeldCard {...BASE_PROPS} {...overrides} />
      </I18nProvider>
    </QueryClientProvider>
  );
}

/** The card in a memory router, which its Back to inbox link needs. */
function renderCard(
  overrides: Partial<HeldCardProps> = {},
  client: QueryClient = stubQueryClient(),
) {
  return renderStageInRouter(makeCard(overrides, client));
}

/**
 * The card on its own path in a router that loads a link's target on intent,
 * as the app's router does. The loader given stands on the Inbox's path.
 */
async function renderCardBesideInbox(loadInbox: () => void): Promise<void> {
  const rootRoute = createRootRoute();
  const held = createRoute({
    getParentRoute: () => rootRoute,
    path: "/held",
    component: () => makeCard({}, stubQueryClient()),
  });
  const inbox = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    loader: loadInbox,
    component: () => null,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([held, inbox]),
    history: createMemoryHistory({ initialEntries: ["/held"] }),
    defaultPreload: "intent",
    defaultPreloadDelay: 0,
  });
  await router.load();
  render(<RouterProvider router={router} />);
}

function readStatusLines(): (string | null)[] {
  return screen.getAllByRole("status").map((region) => region.textContent);
}

async function openMoreRuns(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: MORE }));
  });
}

async function chooseEveryPush(): Promise<void> {
  await openMoreRuns();
  await act(async () => {
    fireEvent.click(screen.getByRole("menuitem", { name: EVERY_PUSH }));
  });
}

function readGroup(title: string): HTMLElement {
  return screen.getByRole("list", { name: title });
}

afterEach(() => {
  cleanup();
  apiFetchMock.mockReset();
});

describe("HeldCard", () => {
  it("says this push has no brief yet in the page heading", async () => {
    await renderCard();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "No brief for this push yet",
    );
  });

  it("names the repository and pull request above the heading", async () => {
    await renderCard({ repoSlug: "octo/hello" });

    const card = screen.getByTestId("brief-held-card");
    expect(within(card).getByText("octo/hello #7")).toBeTruthy();
  });

  it("names the pull request by number until the repository is known", async () => {
    await renderCard();

    expect(screen.getByText("#7")).toBeTruthy();
  });

  it("links back to the Inbox through the router", async () => {
    await renderCard();

    const back = screen.getByRole("link", { name: "Back to inbox" });
    expect(back.getAttribute("href")).toBe("/");
    expect(back.getAttribute("data-size")).toBe("sm");
  });

  it("starts loading the Inbox when the pointer rests on Back to inbox", async () => {
    const loadInbox = vi.fn();
    await renderCardBesideInbox(loadInbox);
    expect(loadInbox).not.toHaveBeenCalled();

    fireEvent.mouseEnter(screen.getByRole("link", { name: "Back to inbox" }));

    await waitFor(() => {
      expect(loadInbox).toHaveBeenCalledTimes(1);
    });
  });

  it("starts loading the Inbox when Back to inbox takes focus", async () => {
    const loadInbox = vi.fn();
    await renderCardBesideInbox(loadInbox);

    fireEvent.focus(screen.getByRole("link", { name: "Back to inbox" }));

    await waitFor(() => {
      expect(loadInbox).toHaveBeenCalledTimes(1);
    });
  });

  it("splits the reasons into waits and changes under h2 titles", async () => {
    await renderCard();

    const titles = screen.getAllByRole("heading", { level: 2 });
    expect(titles.map((title) => title.textContent)).toEqual([
      "Waiting on",
      "Needs a change first",
    ]);
    expect(
      within(readGroup("Waiting on")).getByText(
        "Waiting for CI: build, e2e still running",
      ),
    ).toBeTruthy();
    expect(
      within(readGroup("Needs a change first")).getByText(
        "Needs this pull request marked ready for review",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "It won't generate by itself until the changes below are made.",
      ),
    ).toBeTruthy();
  });

  it("nests an any group's members under one line", async () => {
    await renderCard();

    const group = screen.getByTestId("held-any-group");
    expect(within(group).getByText("One of these must change:")).toBeTruthy();
    expect(
      within(group).getByText("CodeRabbit finished without approving"),
    ).toBeTruthy();
    expect(
      within(group).getByText("1284 changed lines, over the 800 maximum"),
    ).toBeTruthy();
  });

  it("shows both lists of one any group condition as one line", async () => {
    const group = makeAnyGroup(
      UnmetFixtures.LABELS,
      UnmetFixtures.EXCLUDED_LABELS,
      UnmetFixtures.READY_FOR_REVIEW,
    );
    await renderCard({ unmetConditions: [group] });

    const [labels, ...others] = screen.getAllByTestId("held-condition");
    expect(labels?.textContent).toContain("Needs the label needs-brief");
    expect(labels?.textContent).toContain("Has the excluded label wip");
    expect(others).toHaveLength(1);
  });

  it("marks each line with its owner in words, seen and spoken", async () => {
    await renderCard({ unmetConditions: [UnmetFixtures.READY_FOR_REVIEW] });

    const line = screen.getByTestId("held-condition");
    expect(within(line).getByTestId("held-condition-owner").textContent).toBe(
      "Instance",
    );
    expect(
      within(line).getByText("this MergeBrief instance's setting"),
    ).toBeTruthy();
  });

  it("ends the list with a line for conditions it could not show", async () => {
    await renderCard({ unmetConditionsPartial: true });

    const partial = screen.getByTestId("held-partial");
    expect(partial.textContent).toBe("Some conditions could not be shown");
    const rows = screen.getByTestId("held-conditions").children;
    expect(rows[rows.length - 1]).toBe(partial);
  });

  it("says why it waits when no condition could be shown", async () => {
    await renderCard({ unmetConditions: [], unmetConditionsPartial: true });

    expect(screen.getByTestId("held-partial").textContent).toBe(
      "Some conditions could not be shown",
    );
  });

  it("shows no partial line for a whole list", async () => {
    await renderCard();

    expect(screen.queryByTestId("held-partial")).toBeNull();
  });

  it("says the head generates by itself when everything waits", async () => {
    await renderCard({ unmetConditions: [UnmetFixtures.CI_RUNNING] });

    expect(
      screen.getByText("It generates by itself once these finish."),
    ).toBeTruthy();
    expect(screen.queryByText("Needs a change first")).toBeNull();
  });

  it("promises nothing when the list was read in part", async () => {
    await renderCard({
      unmetConditions: [UnmetFixtures.CI_RUNNING],
      unmetConditionsPartial: true,
    });

    expect(
      screen.getByText("Its trigger conditions are not met yet."),
    ).toBeTruthy();
    expect(
      screen.queryByText("It generates by itself once these finish."),
    ).toBeNull();
  });

  it("offers Generate brief to a pusher", async () => {
    await renderCard();

    expect(screen.getByRole("button", { name: GENERATE })).toBeTruthy();
  });

  it.each([
    ["a viewer without push access", { viewerCanPush: false }],
    ["a PR outside an installation", { appInstalled: false }],
  ] as const)("offers no Generate brief to %s", async (_who, overrides) => {
    await renderCard(overrides);

    expect(screen.queryByRole("button", { name: GENERATE })).toBeNull();
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(2);
  });

  it.each(["closed", "merged"] as const)(
    "on a %s PR says no brief was generated and lists no reasons",
    async (prState) => {
      await renderCard({ prState });

      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
        t("pulls.held.notOpenHeading"),
      );
      expect(screen.queryByRole("button", { name: GENERATE })).toBeNull();
      expect(screen.queryByTestId("held-conditions")).toBeNull();
      expect(screen.getByText(t("pulls.held.lead.notOpen"))).toBeTruthy();
    },
  );

  it("releases the held head and refreshes the meta read", async () => {
    answerApiFetch(apiFetchMock, 202);
    const client = stubQueryClient();
    const onAnnounce = vi.fn();
    const view = await renderCard({ onAnnounce }, client);
    const invalidate = vi
      .spyOn(client, "invalidateQueries")
      .mockImplementation(async () => {
        view.update(null);
      });

    fireEvent.click(screen.getByRole("button", { name: GENERATE }));

    expect(apiFetchMock).toHaveBeenCalledWith(
      "/api/repos/424242/pulls/7/regenerate",
      { method: "POST" },
    );
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: META_KEY });
    });
  });

  it("says so when the head stopped being held before the click", async () => {
    answerApiFetch(apiFetchMock, 409, "generation-not-regenerable");
    await renderCard();

    fireEvent.click(screen.getByRole("button", { name: GENERATE }));

    await waitFor(() => {
      expect(readStatusLines()).toContain("This push is no longer held.");
    });
  });

  it("holds the button busy and sends one request while pending", async () => {
    let settle: (response: Response) => void = () => undefined;
    apiFetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        settle = resolve;
      }),
    );
    await renderCard();
    const button = screen.getByRole("button", { name: GENERATE });

    fireEvent.click(button);
    fireEvent.click(button);

    const busy = screen.getByRole("button", { name: /generating/i });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(apiFetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      settle(new Response(null, { status: 202 }));
    });
  });

  it("offers generate on every push in a menu beside Generate brief", async () => {
    await renderCard();

    await openMoreRuns();

    expect(
      screen.getByRole("menuitem", { name: EVERY_PUSH, description: HINT }),
    ).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it.each([
    ["a viewer without push access", { viewerCanPush: false }],
    ["a PR outside an installation", { appInstalled: false }],
    ["a closed PR", { prState: "closed" }],
    ["a PR that already generates every push", { generateEveryPush: true }],
  ] as const)("offers no every-push menu to %s", async (_who, overrides) => {
    await renderCard(overrides);

    expect(screen.queryByRole("button", { name: MORE })).toBeNull();
  });

  it("turns every push on from the menu, busy while pending", async () => {
    let settle: (response: Response) => void = () => undefined;
    apiFetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        settle = resolve;
      }),
    );
    const client = stubQueryClient();
    const onAnnounce = vi.fn();
    const view = await renderCard({ onAnnounce }, client);
    const invalidate = vi
      .spyOn(client, "invalidateQueries")
      .mockImplementation(async () => {
        view.update(null);
      });

    await chooseEveryPush();

    const busy = screen.getByRole("button", { name: /generating/i });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(
      screen.getByRole("button", { name: MORE }).getAttribute("aria-disabled"),
    ).toBe("true");
    expect(apiFetchMock).toHaveBeenCalledTimes(1);
    expect(apiFetchMock).toHaveBeenCalledWith(
      "/api/repos/424242/pulls/7/generate-every-push/on",
      { method: "POST" },
    );
    await act(async () => {
      settle(new Response(null, { status: 204 }));
    });
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: META_KEY });
    });
    await waitFor(() => {
      expect(onAnnounce).toHaveBeenCalledWith(
        "Every push on this pull request now generates a brief.",
      );
    });
  });

  it("shows why under the buttons when the every-push write is refused", async () => {
    answerApiFetch(apiFetchMock, 404, "not-found");
    const onAnnounce = vi.fn();
    await renderCard({ onAnnounce });

    await chooseEveryPush();

    const refusal =
      "Changing this needs push access to this repository and the MergeBrief App installed on it.";
    await waitFor(() => {
      expect(onAnnounce).toHaveBeenCalledWith(refusal);
    });
    await waitFor(() => {
      expect(screen.getByText(refusal).getAttribute("role")).toBeNull();
    });
    expect(screen.getByRole("button", { name: GENERATE })).toBeTruthy();
  });
});
