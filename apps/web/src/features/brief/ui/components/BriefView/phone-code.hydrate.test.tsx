// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup } from "@testing-library/react";
import type { ReactElement } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  FixtureBriefView,
  largeFirstChunkBriefFixture,
  type BriefViewOverrides,
} from "@web/features/brief/test-utils";
import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";
import { I18nProvider } from "@web/i18n/I18nProvider";
import { resetMediaQueries, setMediaQueryMatches } from "@web/test/setup";
import { clearPreferenceCookie } from "@web/utils/preference-cookie";
import { PHONE_CODE_COOKIE } from "./reading/consts";
import { writePhoneCodeShown } from "./reading/phone-code-storage";

const PENDING_MARK = "[data-code-pending]";
const AWAITS_VIEWPORT_MARK = "[data-awaits-viewport]";
const LARGE_NOTICE = '[data-testid="large-chunk-notice"]';
const LARGE_FIRST_CHUNK = { brief: largeFirstChunkBriefFixture };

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

function readExpanded(container: HTMLElement): (string | null)[] {
  const toggles = container.querySelectorAll('[data-testid="chunk-toggle"]');
  return [...toggles].map((toggle) => toggle.getAttribute("aria-expanded"));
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

describe("a large chunk the server rendered for a reader who shows all code", () => {
  beforeEach(() => {
    writePhoneCodeShown(true);
  });

  it("arrives open beside its notice, marked for the stylesheet", async () => {
    const container = await mountServerPage(LARGE_FIRST_CHUNK);

    expect(readExpanded(container)).toEqual(["true", "true"]);
    expect(container.querySelectorAll(AWAITS_VIEWPORT_MARK)).toHaveLength(1);
    expect(container.querySelector(LARGE_NOTICE)).not.toBeNull();
  });

  it("stays open on a phone without a hydration mismatch", async () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    const container = await mountServerPage(LARGE_FIRST_CHUNK);

    const onRecoverableError = await hydratePage(container, LARGE_FIRST_CHUNK);

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(readExpanded(container)).toEqual(["true", "true"]);
    expect(container.querySelector(AWAITS_VIEWPORT_MARK)).toBeNull();
    expect(container.querySelector(LARGE_NOTICE)).toBeNull();
  });

  it("closes to its notice on a wide screen and drops the mark", async () => {
    const container = await mountServerPage(LARGE_FIRST_CHUNK);

    const onRecoverableError = await hydratePage(container, LARGE_FIRST_CHUNK);

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(readExpanded(container)).toEqual(["false", "true"]);
    expect(container.querySelector(AWAITS_VIEWPORT_MARK)).toBeNull();
    expect(container.querySelector(LARGE_NOTICE)).not.toBeNull();
  });
});
