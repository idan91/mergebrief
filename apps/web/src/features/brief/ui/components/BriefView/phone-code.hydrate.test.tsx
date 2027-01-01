// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactElement } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DiffViews } from "@web/components/DiffRows/types";
import {
  FixtureBriefView,
  largeFirstChunkBriefFixture,
  largeReplacementBriefFixture,
  longGroupBriefFixture,
  resetHistoryEntry,
  savedScrollFixture,
  savedScrollOffsetFixture,
  stubFreshHistoryEntry,
  stubReturnedHistoryEntry,
  type BriefViewOverrides,
} from "@web/features/brief/test-utils";
import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";
import { I18nProvider } from "@web/i18n/I18nProvider";
import {
  resetMediaQueries,
  resetViewportWidth,
  setMediaQueryMatches,
  setViewportWidth,
} from "@web/test/setup";
import { clearPreferenceCookie } from "@web/utils/preference-cookie";
import { PHONE_CODE_COOKIE } from "./reading/consts";
import {
  readPhoneCodeShown,
  writePhoneCodeShown,
} from "./reading/phone-code-storage";
import { CARD_BLEED_QUERY } from "./reading/useWrapColumns";

const PENDING_MARK = "[data-code-pending]";
const LARGE_NOTICE = '[data-testid="large-chunk-notice"]';
const LARGE_FIRST_CHUNK = { brief: largeFirstChunkBriefFixture };
const PENDING_PHONE_CARDS = '[data-testid="pending-phone-cards"]';
const CHUNK_TOGGLE = '[data-testid="chunk-toggle"]';
const LONG_GROUP = { brief: longGroupBriefFixture };
const SPLIT_GROUP = '[data-testid="story-group"][data-diff-view="split"]';
const SPLIT_REPLACEMENT: BriefViewOverrides = {
  brief: largeReplacementBriefFixture,
  searchParams: { diff: DiffViews.SPLIT },
};
const PHONE_WIDTH_PX = 390;
const LONG_GROUP_SIZE = longGroupBriefFixture.chunks.length;
/** The open cards that fill the server's window: the first and the one its overscan adds. */
const SERVER_WINDOW_SIZE = 2;

let root: Root | undefined;

/** The screen in a router of its own, as the server and the browser each build it. */
async function buildPage(overrides: BriefViewOverrides): Promise<ReactElement> {
  const queryClient = new QueryClient();
  const rootRoute = createRootRoute({
    component: () => (
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <FixtureBriefView {...overrides} />
        </I18nProvider>
      </QueryClientProvider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();

  return <RouterProvider router={router} />;
}

async function mountServerPage(
  overrides: BriefViewOverrides = {},
): Promise<HTMLElement> {
  const container = document.createElement("div");
  container.innerHTML = renderToString(await buildPage(overrides));
  document.body.append(container);
  return container;
}

async function hydratePage(
  container: HTMLElement,
  overrides: BriefViewOverrides = {},
) {
  const onRecoverableError = vi.fn();
  const page = await buildPage(overrides);
  await act(async () => {
    root = hydrateRoot(container, page, { onRecoverableError });
    await Promise.resolve();
  });
  return onRecoverableError;
}

function isSavedScroll(scrollArgs: unknown[]): boolean {
  const [options] = scrollArgs;
  return (
    typeof options === "object" &&
    options !== null &&
    "top" in options &&
    options.top === savedScrollOffsetFixture.scrollY
  );
}

/** What `selector` found in the page at each scroll to the saved offset: null once what it names is gone. */
function watchSavedScrolls(
  container: HTMLElement,
  selector: string,
): (Element | null)[] {
  const pendingAtScrolls: (Element | null)[] = [];
  vi.mocked(window.scrollTo).mockImplementation((...scrollArgs: unknown[]) => {
    if (isSavedScroll(scrollArgs)) {
      pendingAtScrolls.push(container.querySelector(selector));
    }
  });
  return pendingAtScrolls;
}

/** A phone this wide, read only by the browser: the server has rendered by now. */
function showOnPhone(widthPx: number): void {
  setMediaQueryMatches(MOBILE_QUERY, true);
  setMediaQueryMatches(CARD_BLEED_QUERY, true);
  setViewportWidth(widthPx);
}

/** Gives every element this width, which a list reads as it attaches: jsdom lays nothing out and reports zero. */
function stubElementWidth(widthPx: number): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ width: widthPx }),
  );
}

function readExpanded(container: HTMLElement): (string | null)[] {
  const toggles = container.querySelectorAll(CHUNK_TOGGLE);
  return [...toggles].map((toggle) => toggle.getAttribute("aria-expanded"));
}

function getCodeSwitch(): HTMLElement {
  return screen.getByRole("switch", { name: "Show all code" });
}

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  cleanup();
  document.body.replaceChildren();
  resetMediaQueries();
  resetViewportWidth();
  resetHistoryEntry();
  clearPreferenceCookie(PHONE_CODE_COOKIE);
  window.sessionStorage.clear();
});

describe("chunk code the server rendered before any viewport was read", () => {
  it("arrives open and marked for a phone's stylesheet to hide", async () => {
    const container = await mountServerPage();

    expect(readExpanded(container)).toEqual(["true", "true"]);
    expect(container.querySelector(PENDING_MARK)).not.toBeNull();
  });

  it("closes on a phone without a hydration mismatch", async () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    const container = await mountServerPage();

    const onRecoverableError = await hydratePage(container);

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(readExpanded(container)).toEqual(["false", "false"]);
    expect(container.querySelector(PENDING_MARK)).toBeNull();
  });

  it("stays open on a wide screen and drops the mark", async () => {
    const container = await mountServerPage();

    const onRecoverableError = await hydratePage(container);

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(readExpanded(container)).toEqual(["true", "true"]);
    expect(container.querySelector(PENDING_MARK)).toBeNull();
  });

  it("arrives unmarked and stays open on a phone that chose to show code", async () => {
    writePhoneCodeShown(true);
    setMediaQueryMatches(MOBILE_QUERY, true);
    const container = await mountServerPage();
    expect(container.querySelector(PENDING_MARK)).toBeNull();

    await hydratePage(container);

    expect(readExpanded(container)).toEqual(["true", "true"]);
  });
});

describe("a large chunk on a reload for a reader who shows all code", () => {
  beforeEach(() => {
    writePhoneCodeShown(true);
  });

  it("arrives behind its notice beside the open chunk, unmarked", async () => {
    const container = await mountServerPage(LARGE_FIRST_CHUNK);

    expect(readExpanded(container)).toEqual(["false", "true"]);
    expect(container.querySelector(LARGE_NOTICE)).not.toBeNull();
    expect(container.querySelector(PENDING_MARK)).toBeNull();
  });

  it("stays behind its notice on a phone, the switch still on", async () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    const container = await mountServerPage(LARGE_FIRST_CHUNK);

    const onRecoverableError = await hydratePage(container, LARGE_FIRST_CHUNK);

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(readExpanded(container)).toEqual(["false", "true"]);
    expect(container.querySelector(LARGE_NOTICE)).not.toBeNull();
    expect(getCodeSwitch().getAttribute("aria-checked")).toBe("true");
    expect(readPhoneCodeShown()).toBe(true);
  });

  it("opens on a phone from its notice's own control", async () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    const container = await mountServerPage(LARGE_FIRST_CHUNK);
    await hydratePage(container, LARGE_FIRST_CHUNK);
    const notice = screen.getByTestId("large-chunk-notice");

    fireEvent.click(within(notice).getByRole("button"));

    await waitFor(() =>
      expect(readExpanded(container)).toEqual(["true", "true"]),
    );
    expect(container.querySelector(LARGE_NOTICE)).toBeNull();
  });

  it("opens on a phone once the reader presses Show all code on again", async () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    const container = await mountServerPage(LARGE_FIRST_CHUNK);
    await hydratePage(container, LARGE_FIRST_CHUNK);

    fireEvent.click(getCodeSwitch());
    await waitFor(() =>
      expect(readExpanded(container)).toEqual(["false", "false"]),
    );
    fireEvent.click(getCodeSwitch());

    await waitFor(() =>
      expect(readExpanded(container)).toEqual(["true", "true"]),
    );
  });

  it("stays behind its notice on a wide screen", async () => {
    const container = await mountServerPage(LARGE_FIRST_CHUNK);

    const onRecoverableError = await hydratePage(container, LARGE_FIRST_CHUNK);

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(readExpanded(container)).toEqual(["false", "true"]);
    expect(container.querySelector(LARGE_NOTICE)).not.toBeNull();
  });
});

describe("a group longer than the server's window, before any viewport was read", () => {
  it("arrives with a closed card for each chunk the window left out", async () => {
    const container = await mountServerPage(LONG_GROUP);
    const pending = container.querySelector(PENDING_PHONE_CARDS);
    const closedCount = LONG_GROUP_SIZE - SERVER_WINDOW_SIZE;

    expect(readExpanded(container)).toEqual([
      ...Array.from({ length: SERVER_WINDOW_SIZE }, () => "true"),
      ...Array.from({ length: closedCount }, () => "false"),
    ]);
    expect(pending?.querySelectorAll(CHUNK_TOGGLE)).toHaveLength(closedCount);
  });

  it("hands a phone its closed cards without a hydration mismatch", async () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    const container = await mountServerPage(LONG_GROUP);

    const onRecoverableError = await hydratePage(container, LONG_GROUP);

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container.querySelector(PENDING_PHONE_CARDS)).toBeNull();
    expect(readExpanded(container)).not.toContain("true");
  });

  it("drops the phone's cards on a wide screen and keeps its own open", async () => {
    const container = await mountServerPage(LONG_GROUP);

    const onRecoverableError = await hydratePage(container, LONG_GROUP);

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container.querySelector(PENDING_PHONE_CARDS)).toBeNull();
    expect(readExpanded(container)).not.toContain("false");
  });

  it("adds no phone cards for a reader who shows all code", async () => {
    writePhoneCodeShown(true);

    const container = await mountServerPage(LONG_GROUP);

    expect(container.querySelector(PENDING_PHONE_CARDS)).toBeNull();
  });
});

describe("a return to a page the reader had scrolled", () => {
  it.each([320, 390, 600])(
    "ends a %ipx-wide phone that shows all code at the saved offset",
    async (widthPx) => {
      writePhoneCodeShown(true);
      const container = await mountServerPage(LONG_GROUP);
      showOnPhone(widthPx);
      stubReturnedHistoryEntry(savedScrollOffsetFixture);

      const onRecoverableError = await hydratePage(container, LONG_GROUP);

      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(window.scrollTo).toHaveBeenCalledWith(savedScrollFixture);
    },
  );

  it("ends a phone that keeps code closed at the saved offset", async () => {
    const container = await mountServerPage(LONG_GROUP);
    const cardsAtScrolls = watchSavedScrolls(container, PENDING_PHONE_CARDS);
    expect(container.querySelector(PENDING_PHONE_CARDS)).not.toBeNull();
    showOnPhone(PHONE_WIDTH_PX);
    stubReturnedHistoryEntry(savedScrollOffsetFixture);

    await hydratePage(container, LONG_GROUP);

    expect(window.scrollTo).toHaveBeenCalledWith(savedScrollFixture);
    expect(cardsAtScrolls).toEqual([null]);
  });

  it("falls back from split to unified before the saved offset", async () => {
    writePhoneCodeShown(true);
    const container = await mountServerPage(SPLIT_REPLACEMENT);
    const splitGroupAtScrolls = watchSavedScrolls(container, SPLIT_GROUP);
    expect(container.querySelector(SPLIT_GROUP)).not.toBeNull();
    showOnPhone(PHONE_WIDTH_PX);
    stubElementWidth(PHONE_WIDTH_PX);
    stubReturnedHistoryEntry(savedScrollOffsetFixture);

    const onRecoverableError = await hydratePage(container, SPLIT_REPLACEMENT);

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(splitGroupAtScrolls).toEqual([null]);
  });

  it("leaves a fresh navigation on a phone where it is", async () => {
    writePhoneCodeShown(true);
    const container = await mountServerPage(LONG_GROUP);
    showOnPhone(PHONE_WIDTH_PX);
    stubReturnedHistoryEntry(savedScrollOffsetFixture);
    stubFreshHistoryEntry();

    await hydratePage(container, LONG_GROUP);

    expect(window.scrollTo).not.toHaveBeenCalledWith(savedScrollFixture);
  });

  it("leaves a wide screen to the router's own restore", async () => {
    writePhoneCodeShown(true);
    const container = await mountServerPage(LONG_GROUP);
    stubReturnedHistoryEntry(savedScrollOffsetFixture);

    await hydratePage(container, LONG_GROUP);

    expect(window.scrollTo).not.toHaveBeenCalledWith(savedScrollFixture);
  });
});
