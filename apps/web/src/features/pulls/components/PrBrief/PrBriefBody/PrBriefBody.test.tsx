// @vitest-environment jsdom
// The wait heading feeds the one polite live region. A screen reader speaks on
// a DOM change, so the contract is: one text change per reason or phase
// change, and none for a poll that returns the same state.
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
import { WaitReasons } from "contract";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as ApiFetchModule from "../../../../../data/apiFetch";

vi.mock("../../../../../data/apiFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiFetchModule>();
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../../../../data/apiFetch";
import { renderInRouter, renderStageInRouter } from "@web/test/router";
import { answerApiFetch, holdRead, stubQueryClient } from "../../../test-utils";
import type { BriefAddressPort } from "@web/features/brief";
import { appI18n, I18nProvider } from "../../../../../i18n/I18nProvider";
import { buildPrDiffQueryOptions } from "../../../queries";
import { deriveBriefRouteState } from "../../../utils/briefRouteState";
import type { DbTimelineSelection } from "../../../utils/dbTimeline";
import type { Mutable } from "types/utils";
import type { GenerationSummary, PrSummary } from "../../../types";
import { makeDiff } from "../WaitCard/changed-files/test-utils";
import { settlePoll } from "../PrBriefContent/DbBriefControls/NewerCommitsChip/test-utils";
import { PrBriefBody, stateAnnouncement } from ".";

const SLOT_LINE =
  "Other briefs are generating. This one starts when a slot frees up.";
const DEBOUNCING_LINE =
  "Holding briefly in case more commits land. The brief starts generating shortly.";

/** A pending generation by default; `undefined` leaves the PR with none. */
function makeMeta(
  generation: Partial<GenerationSummary> | undefined,
): PrSummary {
  const meta: Mutable<PrSummary> = {
    repoId: "424242",
    repoSlug: "octo/hello",
    prNumber: 7,
    title: "t",
    state: "open",
    headSha: "head-1",
    briefAvailable: false,
    draft: false,
    viewerIsAuthor: false,
    viewerCanResolve: false,
    viewerCanPush: false,
    generateEveryPush: false,
    appInstalled: true,
    behind: false,
    updatedAt: "2026-07-06T12:00:00.000Z",
  };
  if (generation !== undefined) {
    meta.generation = {
      status: "pending",
      attempts: 0,
      updatedAt: "2026-07-06T12:00:00.000Z",
      ...generation,
    };
  }
  return meta;
}

function ignoreNavigation(): void {}

const IGNORED_ADDRESS: BriefAddressPort = {
  link: undefined,
  navigateLink: ignoreNavigation,
  setFocusParam: ignoreNavigation,
  clearDiffParam: ignoreNavigation,
  navigateSearch: ignoreNavigation,
};

const QUERY_CLIENT = new QueryClient();

const STORED_POINT = {
  headSha: "head-0",
  baseSha: "base-0",
  headIndex: 1,
  comparisons: {},
};

/** One stored revision behind a later push the link names. */
const TIMELINE: DbTimelineSelection = {
  points: [STORED_POINT],
  selected: STORED_POINT,
  selectedIndex: 0,
  degraded: false,
};

/** A fresh meta object per call, the way each poll hands the route a new one. */
function makeBody(
  generation: Partial<GenerationSummary>,
  timeline?: DbTimelineSelection,
) {
  return makeBodyFor(makeMeta(generation), timeline);
}

function makeBodyFor(
  meta: PrSummary,
  timeline?: DbTimelineSelection,
  client: QueryClient = QUERY_CLIENT,
) {
  return (
    <QueryClientProvider client={client}>
      <I18nProvider>
        <PrBriefBody
          meta={meta}
          address={IGNORED_ADDRESS}
          onConversationFilterChange={ignoreNavigation}
          prNumber={meta.prNumber}
          repoId={meta.repoId}
          searchParams={{}}
          state={deriveBriefRouteState(meta, undefined)}
          timeline={timeline}
        />
      </I18nProvider>
    </QueryClientProvider>
  );
}

/** The page's region leads the switch; a state card may carry its own. */
function getPageRegion(): HTMLElement {
  const [region] = screen.getAllByRole("status");
  if (region === undefined) {
    throw new Error("expected the page's live region");
  }
  return region;
}

function readRegions(): (string | null)[] {
  return screen.getAllByRole("status").map((region) => region.textContent);
}

function watchLiveRegion() {
  const region = getPageRegion();
  const changes: string[] = [];
  // One entry per mutation record: callbacks batch, so counting callbacks
  // would read two text changes as one.
  const observer = new MutationObserver((records) => {
    const texts = records.map(() => region.textContent);
    changes.push(...texts);
  });
  observer.observe(region, {
    characterData: true,
    childList: true,
    subtree: true,
  });
  return { region, changes, observer };
}

afterEach(cleanup);

describe("PrBriefBody wait announcements", () => {
  it("announces the wait reason in the polite live region", () => {
    render(makeBody({ waitReason: WaitReasons.DEBOUNCING }));

    const region = getPageRegion();

    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.textContent).toBe(DEBOUNCING_LINE);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      DEBOUNCING_LINE,
    );
  });

  it("announces once when the wait reason changes", async () => {
    const view = render(makeBody({ waitReason: WaitReasons.DEBOUNCING }));
    const { changes, observer } = watchLiveRegion();

    view.rerender(makeBody({ waitReason: WaitReasons.WAITING_FOR_SLOT }));
    view.rerender(makeBody({ waitReason: WaitReasons.WAITING_FOR_SLOT }));
    await Promise.resolve();
    observer.disconnect();

    expect(changes).toEqual([SLOT_LINE]);
  });

  it("announces once when the phase changes", async () => {
    const view = render(makeBody({ status: "running", phase: "fetching" }));
    const { changes, observer } = watchLiveRegion();

    view.rerender(makeBody({ status: "running", phase: "writing" }));
    view.rerender(makeBody({ status: "running", phase: "writing" }));
    await Promise.resolve();
    observer.disconnect();

    expect(changes).toEqual(["Saving the brief…"]);
  });
});

describe("PrBriefBody parts progress", () => {
  it("reads a landed part in its own region without re-announcing the wait", async () => {
    const running = { status: "running", phase: "generating" } as const;
    const view = render(makeBody({ ...running, parts: { done: 1, total: 6 } }));
    const { changes, observer } = watchLiveRegion();

    view.rerender(makeBody({ ...running, parts: { done: 2, total: 6 } }));
    await Promise.resolve();
    observer.disconnect();

    expect(changes).toEqual([]);
    const note = screen.getByTestId("wait-progress");
    expect(note.textContent.trim()).toBe("Part 2 of 6 done.");
    expect(note.getAttribute("aria-live")).toBe("polite");
    expect(document.activeElement).toBe(document.body);
  });
});

describe("PrBriefBody state cards under a timeline", () => {
  it("announces the state card, not the stored revision", () => {
    render(makeBody({ status: "failed" }, TIMELINE));

    expect(getPageRegion().textContent).toBe("Brief generation failed.");
  });

  it("announces the wait once a queued run swaps the failed card", async () => {
    const view = render(makeBody({ status: "failed" }, TIMELINE));
    const { changes, observer } = watchLiveRegion();

    view.rerender(makeBody({ waitReason: WaitReasons.DEBOUNCING }, TIMELINE));
    await Promise.resolve();
    observer.disconnect();

    expect(changes).toEqual([DEBOUNCING_LINE]);
  });
});

describe("PrBriefBody awaiting trigger", () => {
  it("renders the on-demand card and announces it politely", () => {
    render(makeBody({ status: "awaiting-trigger" }));

    expect(screen.getByTestId("brief-awaiting-trigger-card")).toBeTruthy();
    expect(getPageRegion().textContent).toBe("Brief available on demand.");
  });

  it("announces the wait once a Generate click swaps the card", async () => {
    const view = render(makeBody({ status: "awaiting-trigger" }, TIMELINE));
    const { changes, observer } = watchLiveRegion();

    view.rerender(makeBody({ waitReason: WaitReasons.DEBOUNCING }, TIMELINE));
    await Promise.resolve();
    observer.disconnect();

    expect(changes).toEqual([DEBOUNCING_LINE]);
  });
});

describe("PrBriefBody awaiting trigger on a closed PR", () => {
  it.each(["closed", "merged"] as const)(
    "announces no brief for a %s PR's waiting head",
    (state) => {
      const meta: PrSummary = {
        ...makeMeta({ status: "awaiting-trigger" }),
        state,
      };
      render(makeBodyFor(meta));

      expect(getPageRegion().textContent).toBe(
        "No brief generated. This pull request is no longer open.",
      );
    },
  );
});

describe("PrBriefBody held", () => {
  it("renders the held panel and announces the hold politely", async () => {
    await renderInRouter(
      makeBody({
        status: "held",
        unmetConditions: [{ kind: "ready-for-review", setBy: "repo" }],
      }),
    );

    expect(screen.getByTestId("brief-held-card")).toBeTruthy();
    expect(getPageRegion().textContent).toBe(
      "No brief for this push yet. Its trigger conditions are not met.",
    );
  });

  it("announces no brief for a closed PR's held head", async () => {
    const meta: PrSummary = {
      ...makeMeta({ status: "held" }),
      state: "closed",
    };
    await renderInRouter(makeBodyFor(meta));

    expect(getPageRegion().textContent).toBe(
      "No brief generated. This pull request is no longer open.",
    );
  });
});

describe("PrBriefBody every-push outcome", () => {
  it("announces every push on after the held panel leaves", async () => {
    answerApiFetch(vi.mocked(apiFetch), 204);
    const client = stubQueryClient();
    const held: PrSummary = {
      ...makeMeta({
        status: "held",
        unmetConditions: [{ kind: "ready-for-review", setBy: "repo" }],
      }),
      viewerCanPush: true,
    };
    const released: PrSummary = {
      ...makeMeta({ status: "pending" }),
      viewerCanPush: true,
      generateEveryPush: true,
    };
    const view = await renderStageInRouter(
      makeBodyFor(held, undefined, client),
    );
    vi.spyOn(client, "invalidateQueries").mockImplementation(async () => {
      view.update(makeBodyFor(released, undefined, client));
    });

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "More ways to generate" }),
      );
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("menuitem", { name: "Generate on every push" }),
      );
    });

    await waitFor(() => {
      const lines = screen
        .getAllByRole("status")
        .map((region) => region.textContent);
      expect(lines).toContain(
        "Every push on this pull request now generates a brief.",
      );
    });
    expect(screen.queryByTestId("brief-held-card")).toBeNull();
  });
});

/** A running generation whose span is known, so the wait page reads its diff. */
function makeWaitingMeta(prNumber: number): PrSummary {
  return {
    ...makeMeta({ status: "running", phase: "generating" }),
    prNumber,
    baseSha: "base-1",
  };
}

/** A client that holds one pull request's diff; any other read stays in flight. */
function stubClientHolding(meta: PrSummary, diff: string): QueryClient {
  vi.mocked(apiFetch).mockReturnValue(new Promise<Response>(() => {}));
  const client = stubQueryClient();
  const { queryKey } = buildPrDiffQueryOptions(
    meta.repoId,
    meta.prNumber,
    meta.baseSha ?? "",
    meta.headSha ?? "",
  );
  client.setQueryData(queryKey, diff);
  return client;
}

describe("PrBriefBody waiting for a brief and its explanation", () => {
  it("shows the explanation as the run's last step", () => {
    const meta: PrSummary = {
      ...makeMeta({ status: "running", phase: "generating" }),
      explainsEveryBrief: true,
    };
    render(makeBodyFor(meta));
    const track = screen.getByRole("list", { name: "Generation progress" });
    const steps = within(track).getAllByRole("listitem");

    expect(steps).toHaveLength(5);
    expect(steps.at(-1)?.textContent).toContain("Explain, not started");
  });

  it("announces the explanation while it is being written", () => {
    render(makeBody({ status: "running", phase: "explaining" }));

    expect(getPageRegion().textContent).toBe("Writing the explanation…");
  });
});

describe("PrBriefBody between two waiting pull requests", () => {
  const FIRST = makeWaitingMeta(7);
  const SECOND = makeWaitingMeta(8);
  const RAIL = { name: "Changed files" };

  function getRailFilter(): HTMLInputElement {
    const rail = screen.getByRole("navigation", RAIL);
    return within(rail).getByRole("searchbox", { name: "Filter files" });
  }

  it("lists no file of the pull request the page just left", () => {
    const client = stubClientHolding(FIRST, makeDiff(["src/first.ts"]));
    const view = render(makeBodyFor(FIRST, undefined, client));
    expect(screen.getByRole("navigation", RAIL)).toBeTruthy();

    view.rerender(makeBodyFor(SECOND, undefined, client));

    expect(screen.queryByTestId("file-tree")).toBeNull();
    expect(screen.queryByText("src/first.ts")).toBeNull();
  });

  it("starts the next pull request with an empty file filter", () => {
    const client = stubClientHolding(FIRST, makeDiff(["src/first.ts"]));
    const view = render(makeBodyFor(FIRST, undefined, client));
    fireEvent.change(getRailFilter(), { target: { value: "first" } });
    expect(getRailFilter().value).toBe("first");

    view.rerender(makeBodyFor(SECOND, undefined, client));
    view.rerender(makeBodyFor(FIRST, undefined, client));

    expect(getRailFilter().value).toBe("");
  });
});

describe("PrBriefBody between two pull requests a reader can generate", () => {
  const GENERATE = "Generate brief";
  const REFUSED = new Response(JSON.stringify({ code: "forbidden" }), {
    status: 403,
  });

  afterEach(() => {
    vi.mocked(apiFetch).mockReset();
  });

  function makeOfferedMeta(
    prNumber: number,
    status: GenerationSummary["status"],
  ): PrSummary {
    return { ...makeMeta({ status }), prNumber, viewerCanPush: true };
  }

  it.each([
    ["held", GENERATE],
    ["awaiting-trigger", GENERATE],
    ["failed", "Regenerate brief"],
  ] as const)("keeps a %s card's run on its own page", async (status, name) => {
    const held = holdRead();
    vi.mocked(apiFetch).mockReturnValue(held.reply);
    const client = stubQueryClient();
    const view = await renderStageInRouter(
      makeBodyFor(makeOfferedMeta(7, status), undefined, client),
    );
    fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.getByRole("button", { busy: true })).toBeTruthy();

    view.update(makeBodyFor(makeOfferedMeta(8, status), undefined, client));
    expect(screen.queryByRole("button", { busy: true })).toBeNull();
    const before = readRegions();
    held.answer(REFUSED.clone());
    await settlePoll();

    expect(readRegions()).toEqual(before);
  });

  it("drops a failed card's refusal on another pull request", async () => {
    vi.mocked(apiFetch).mockResolvedValue(REFUSED.clone());
    const client = stubQueryClient();
    const view = await renderStageInRouter(
      makeBodyFor(makeOfferedMeta(7, "failed"), undefined, client),
    );
    const before = screen.getByRole("main").textContent;
    fireEvent.click(screen.getByRole("button", { name: "Regenerate brief" }));
    await waitFor(() => {
      expect(screen.getByRole("main").textContent).not.toBe(before);
      expect(screen.queryByRole("button", { busy: true })).toBeNull();
    });

    view.update(makeBodyFor(makeOfferedMeta(8, "failed"), undefined, client));

    expect(screen.getByRole("main").textContent).toBe(before);
  });

  it("keeps the every-push outcome off another pull request", async () => {
    const held = holdRead();
    vi.mocked(apiFetch).mockReturnValue(held.reply);
    const client = stubQueryClient();
    const view = await renderStageInRouter(
      makeBodyFor(makeOfferedMeta(7, "held"), undefined, client),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: appI18n.t("pulls.held.generate.more"),
      }),
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Generate on every push" }),
    );

    view.update(makeBodyFor(makeOfferedMeta(8, "held"), undefined, client));
    const before = readRegions();
    held.answer(REFUSED.clone());
    await settlePoll();

    expect(readRegions()).toEqual(before);
  });
});

describe("PrBriefBody superseded announcement", () => {
  it("says a closed installation PR stopped, not that a newer brief comes", () => {
    const meta: PrSummary = {
      ...makeMeta({ status: "superseded" }),
      state: "closed",
    };

    expect(stateAnnouncement(appI18n.t, { kind: "superseded" }, meta)).toBe(
      "Generation stopped. This pull request is no longer open.",
    );
  });

  it("keeps the newer-revision line while the PR is open", () => {
    const meta = makeMeta({ status: "superseded" });

    expect(stateAnnouncement(appI18n.t, { kind: "superseded" }, meta)).toBe(
      "A newer revision is on the way.",
    );
  });
});

describe("stateAnnouncement on a large run's refusal", () => {
  it("announces the runs a large run lacked, not a reached cap", () => {
    const meta = makeMeta({ status: "capped" });
    const state = {
      kind: "capped",
      cappedAt: "2026-08-03T18:30:00.000Z",
      units: { needed: 9, left: 4, cap: 9 },
    } as const;

    expect(stateAnnouncement(appI18n.t, state, meta)).toBe(
      "This pull request is too large for this instance's daily cap.",
    );
  });
});
