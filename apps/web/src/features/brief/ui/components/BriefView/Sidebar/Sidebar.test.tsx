// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DiffViews, type DiffView } from "@web/components/DiffRows/types";
import { ReviewSessionProvider } from "@web/features/review/session";
import { appI18n } from "@web/i18n/I18nProvider";
import { briefFixture } from "@web/features/brief/test-utils";
import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";
import { resetMediaQueries, setMediaQueryMatches } from "@web/test/setup";
import { moveFocusOnDuringSheetExit } from "@web/test/sheets";
import { GroupViewKinds } from "../../../../model/utils/remainder";
import { buildBriefViewModel } from "../../../../model/utils/view-model";
import {
  createReadingPositionStore,
  ReadingPositionProvider,
} from "../reading/reading-position";
import { Button } from "@web/components/Button";
import type { ViewportBand } from "@web/hooks/useViewportBoundary";
import { deriveInventory } from "../../ChangeInventory/utils";
import type { Inventory } from "../../ChangeInventory/types";
import { Sidebar } from ".";
import { clearPreferenceCookie } from "@web/utils/preference-cookie";
import {
  readSidebarPreference,
  SIDEBAR_COOKIE,
  SIDEBAR_OVERLAY_COOKIE,
  writeSidebarPreference,
} from "./storage";
import { useSidebarState } from "./useSidebarState";
import { CHUNK_ROW_SELECTOR } from "./Tabs/ThisPr/ChunkRows/consts";
import { waitForFrame } from "./test-utils";
import { SIDEBAR_OVERLAY_QUERY, SIDEBAR_PANEL_ID } from "./consts";
import type { RevisionTimelinePlan } from "../../../../model/types";
import type { ShownButtonRef } from "../hooks/usePhoneChrome";

import type * as RevisionsModule from "./Tabs/Revisions";
import type { RevisionsProps } from "./Tabs/Revisions";
import type * as ThisPrModule from "./Tabs/ThisPr";
import type { ThisPrProps } from "./Tabs/ThisPr";

const tabFault = vi.hoisted(() => ({ thisPr: false, revisions: false }));

vi.mock("./Tabs/ThisPr", async (importOriginal) => {
  const actual = await importOriginal<typeof ThisPrModule>();
  function FaultyThisPr(props: ThisPrProps) {
    if (tabFault.thisPr) {
      throw new Error("tab failed");
    }
    return <actual.ThisPr {...props} />;
  }
  return { ...actual, ThisPr: FaultyThisPr };
});

vi.mock("./Tabs/Revisions", async (importOriginal) => {
  const actual = await importOriginal<typeof RevisionsModule>();
  function FaultyRevisions(props: RevisionsProps) {
    if (tabFault.revisions) {
      throw new Error("tab failed");
    }
    return <actual.Revisions {...props} />;
  }
  return { ...actual, Revisions: FaultyRevisions };
});

const model = buildBriefViewModel(briefFixture);
const firstGroup = model.groups[0];
if (!firstGroup || firstGroup.kind !== GroupViewKinds.ATTRIBUTED) {
  throw new Error("fixture has no attributed group");
}

afterEach(() => {
  cleanup();
  resetMediaQueries();
  window.localStorage.clear();
  clearPreferenceCookie(SIDEBAR_COOKIE);
  clearPreferenceCookie(SIDEBAR_OVERLAY_COOKIE);
  document.body.style.overflow = "";
});

interface HarnessProps {
  jumpToGroup?: (groupId: string) => void;
  jumpToGroupHeading?: (groupId: string) => void;
  jumpToChunk?: (chunkId: string, focus: boolean) => void;
  toggleShortcuts?: () => void;
  scrollToTop?: () => void;
  groupThreadCounts?: ReadonlyMap<string, number>;
  band?: ViewportBand;
  pending?: boolean;
  diffView?: DiffView;
  toggleDiffView?: () => void;
  /** False renders the foot without the split view control. */
  diffToggleWired?: boolean;
  revisions?: RevisionTimelinePlan;
  inventory?: Inventory;
  /** The screen keys the Sidebar per brief; a new key remounts it. */
  sidebarKey?: string;
  sheetTriggerRef?: ShownButtonRef;
}

function noop(): void {}

function Harness({
  jumpToGroup = noop,
  jumpToGroupHeading = noop,
  jumpToChunk,
  toggleShortcuts = noop,
  scrollToTop = noop,
  groupThreadCounts,
  band = "desktop",
  pending = false,
  diffView = DiffViews.UNIFIED,
  toggleDiffView = noop,
  diffToggleWired = true,
  revisions,
  inventory,
  sidebarKey,
  sheetTriggerRef,
}: HarnessProps) {
  const state = useSidebarState(band, true, sidebarKey ?? "brief-a");
  return (
    <>
      <Button data-testid="outside-toggle" onClick={state.toggle}>
        toggle
      </Button>
      <Sidebar
        key={sidebarKey}
        band={band}
        groupThreadCounts={groupThreadCounts}
        groups={model.groups}
        inventory={inventory}
        jumpToGroup={jumpToGroup}
        jumpToGroupHeading={jumpToGroupHeading}
        jumpToChunk={jumpToChunk}
        scrollToTop={scrollToTop}
        pending={pending}
        state={state}
        toggleShortcuts={toggleShortcuts}
        diffView={diffView}
        toggleDiffView={diffToggleWired ? toggleDiffView : undefined}
        revisions={revisions}
        sheetTriggerRef={sheetTriggerRef}
      />
    </>
  );
}

function renderSidebar(
  props: HarnessProps = {},
  activeGroupId: string | null = null,
) {
  const store = createReadingPositionStore();
  if (activeGroupId !== null) {
    const chunkId =
      model.groups.find((group) => group.id === activeGroupId)?.chunks[0]?.id ??
      "unknown";
    store.getState().actions.setActive(chunkId, activeGroupId);
  }
  return render(
    <ReviewSessionProvider briefId="fixture-brief" model={model}>
      <ReadingPositionProvider store={store}>
        <Harness {...props} />
      </ReadingPositionProvider>
    </ReviewSessionProvider>,
  );
}

function makeRevisionPlan(
  current = "a",
  selectRevision: (key: string) => void = vi.fn(),
): RevisionTimelinePlan {
  return {
    view: {
      rows: [
        {
          key: "b",
          ordinal: 2,
          shortSha: "bbbbbbb",
          current: current === "b",
          newest: true,
        },
        {
          key: "a",
          ordinal: 1,
          shortSha: "aaaaaaa",
          current: current === "a",
          newest: false,
        },
      ],
    },
    selectRevision,
  };
}

/** A sidebar the test can move to another brief, as a revision pick does. */
function renderSwitchingSidebar(band: ViewportBand) {
  const store = createReadingPositionStore();
  const selectRevision = vi.fn();
  const renderTree = (current: string, pending: boolean) => (
    <ReadingPositionProvider store={store}>
      <Harness
        band={band}
        pending={pending}
        revisions={makeRevisionPlan(current, selectRevision)}
        sidebarKey={current}
      />
    </ReadingPositionProvider>
  );
  const view = render(renderTree("a", false));
  return { view, renderTree, selectRevision };
}

function chevron(): HTMLElement {
  return screen.getByRole("button", { name: /sidebar/ });
}

describe("Sidebar", () => {
  it("is a named complementary landmark holding the group lines", () => {
    renderSidebar();
    const aside = screen.getByRole("complementary", { name: "Sidebar" });
    expect(aside.getAttribute("data-state")).toBe("collapsed");
    expect(
      screen.getByRole("navigation", { name: "Change groups" }),
    ).toBeTruthy();
  });

  it("starts collapsed with the panel hidden and the chevron wired to it", () => {
    renderSidebar();
    const trigger = chevron();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    const caret = trigger.querySelector('[data-icon="caret-down"]');
    expect(caret?.getAttribute("data-rotation")).toBe("90");
    const panelId = trigger.getAttribute("aria-controls");
    expect(panelId).toBeTruthy();
    expect(document.getElementById(panelId ?? "")?.hidden).toBe(true);
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("expands from the chevron, keeps focus on it, and writes the preference", () => {
    renderSidebar();
    const trigger = chevron();
    trigger.focus();

    fireEvent.click(trigger);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.getAttribute("aria-label")).toBe("Collapse sidebar");
    const caret = trigger.querySelector('[data-icon="caret-down"]');
    expect(caret?.getAttribute("data-rotation")).toBe("270");
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByRole("tablist", { name: "Sidebar tabs" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "This PR" })).toBeTruthy();
    expect(screen.getByRole("tabpanel")).toBeTruthy();
    expect(readSidebarPreference()).toEqual({
      expanded: true,
      tab: "this-pr",
    });
  });

  it("Escape in the expanded sidebar collapses it and returns focus", () => {
    const windowListener = vi.fn();
    window.addEventListener("keydown", windowListener);
    renderSidebar();
    fireEvent.click(chevron());
    const tab = screen.getByRole("tab", { name: "This PR" });
    tab.focus();

    fireEvent.keyDown(tab, { key: "Escape" });

    expect(chevron().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(chevron());
    expect(windowListener).not.toHaveBeenCalled();
    window.removeEventListener("keydown", windowListener);
  });

  it("lets Escape through while collapsed", () => {
    const windowListener = vi.fn();
    window.addEventListener("keydown", windowListener);
    renderSidebar();

    fireEvent.keyDown(chevron(), { key: "Escape" });

    expect(windowListener).toHaveBeenCalledTimes(1);
    window.removeEventListener("keydown", windowListener);
  });

  it("a keyboard-activated row takes the heading scroll and never collapses", () => {
    const jumpToGroup = vi.fn();
    const jumpToGroupHeading = vi.fn();
    renderSidebar({ jumpToGroup, jumpToGroupHeading });
    fireEvent.click(chevron());
    const rowName = firstGroup.group.title || firstGroup.group.summary;
    const row = screen.getAllByRole("button", { name: new RegExp(rowName) });
    const listRow = row.find((candidate) => candidate.closest("li") !== null);
    if (!listRow) {
      throw new Error("no list row");
    }

    expect(listRow.textContent).toContain(
      `0 of ${firstGroup.chunks.length} viewed`,
    );
    fireEvent.click(listRow, { detail: 0 });

    expect(jumpToGroupHeading).toHaveBeenCalledWith(firstGroup.id);
    expect(jumpToGroup).not.toHaveBeenCalled();
    expect(chevron().getAttribute("aria-expanded")).toBe("true");
  });

  it("a pointer click on a line takes the plain jump", () => {
    const jumpToGroup = vi.fn();
    const jumpToGroupHeading = vi.fn();
    renderSidebar({ jumpToGroup, jumpToGroupHeading });
    const rowName = firstGroup.group.title || firstGroup.group.summary;

    fireEvent.click(screen.getByRole("button", { name: rowName }), {
      detail: 1,
    });

    expect(jumpToGroup).toHaveBeenCalledWith(firstGroup.id);
    expect(jumpToGroupHeading).not.toHaveBeenCalled();
  });

  it("ignores the phone bar's empty trigger off phones", () => {
    renderSidebar({ sheetTriggerRef: { current: undefined } });
    fireEvent.click(chevron());
    screen.getAllByRole("tab")[0]?.focus();

    fireEvent.keyDown(screen.getAllByRole("tab")[0] as HTMLElement, {
      key: "Escape",
    });

    expect(document.activeElement).toBe(chevron());
  });

  it("a collapse the sidebar did not start returns focus to the chevron", () => {
    renderSidebar();
    fireEvent.click(chevron());
    const tab = screen.getByRole("tab", { name: "This PR" });
    tab.focus();

    fireEvent.click(screen.getByTestId("outside-toggle"));

    expect(chevron().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(chevron());
  });

  it("a collapse with focus elsewhere leaves focus alone", () => {
    renderSidebar();
    fireEvent.click(chevron());
    const outside = screen.getByTestId("outside-toggle");
    outside.focus();

    fireEvent.click(outside);

    expect(chevron().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(outside);
  });

  it("goes inert while a revision load is pending", () => {
    renderSidebar({ pending: true });
    expect(
      screen.getByRole("complementary", { hidden: true }).hasAttribute("inert"),
    ).toBe(true);
  });

  it("marks the current group in both the lines and the list", () => {
    renderSidebar({}, firstGroup.id);
    fireEvent.click(chevron());
    const rowName = firstGroup.group.title || firstGroup.group.summary;
    const current = screen
      .getAllByRole("button", { name: new RegExp(rowName) })
      .filter((candidate) => candidate.getAttribute("aria-current") === "true");
    expect(current).toHaveLength(2);
  });

  it("scroll-to-top scrolls the page and ? toggles the shortcuts", () => {
    const scrollToTop = vi.fn();
    const toggleShortcuts = vi.fn();
    renderSidebar({ scrollToTop, toggleShortcuts });

    fireEvent.click(screen.getByRole("button", { name: "Scroll to top" }));
    fireEvent.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));

    expect(scrollToTop).toHaveBeenCalledTimes(1);
    expect(toggleShortcuts).toHaveBeenCalledTimes(1);
  });
});

describe("Sidebar lying on the story", () => {
  const STORED_OPEN = { expanded: true, tab: "this-pr" };

  beforeEach(() => {
    setMediaQueryMatches(SIDEBAR_OVERLAY_QUERY, true);
  });

  function openPanel(props: HarnessProps = {}) {
    renderSidebar(props);
    fireEvent.click(chevron());
    expect(readSidebarPreference()).toEqual(STORED_OPEN);
  }

  const listRowName = firstGroup.group.title || firstGroup.group.summary;

  function getListRow(): HTMLElement {
    const row = screen
      .getAllByRole("button", { name: new RegExp(listRowName) })
      .find((candidate) => candidate.closest("li") !== null);
    if (row === undefined) {
      throw new Error("no list row");
    }
    return row;
  }

  function expectDismissed() {
    expect(chevron().getAttribute("aria-expanded")).toBe("false");
    expect(readSidebarPreference()).toEqual(STORED_OPEN);
  }

  it("a group picked with a pointer leaves the panel open for the next pick", () => {
    const jumpToGroup = vi.fn();
    openPanel({ jumpToGroup });
    const row = getListRow();

    fireEvent.click(row, { detail: 1 });
    fireEvent.click(row, { detail: 1 });

    expect(jumpToGroup).toHaveBeenCalledTimes(2);
    expect(chevron().getAttribute("aria-expanded")).toBe("true");
  });

  it("turns the sliding panel inert and hands the chevron its focus", async () => {
    openPanel();
    await act(waitForFrame);
    const panel = document.getElementById(SIDEBAR_PANEL_ID);
    const row = getListRow();
    row.focus();
    expect(panel?.hasAttribute("inert")).toBe(false);

    fireEvent.click(document.body);

    expect(row.isConnected).toBe(true);
    expect(panel?.hasAttribute("inert")).toBe(true);
    expect(document.activeElement).toBe(chevron());
  });

  it("a keyboard pick closes the panel and still takes the heading jump", () => {
    const jumpToGroupHeading = vi.fn();
    openPanel({ jumpToGroupHeading });

    fireEvent.click(getListRow(), { detail: 0 });

    expect(jumpToGroupHeading).toHaveBeenCalledWith(firstGroup.id);
    expectDismissed();
  });

  function pickChunkFromSearch(detail: number) {
    const jumpToChunk = vi.fn();
    openPanel({
      jumpToChunk,
      inventory: deriveInventory(appI18n.t, model, undefined),
    });
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "leak.ts" },
    });

    fireEvent.click(screen.getByRole("button", { name: "leak.ts" }), {
      detail,
    });

    expect(jumpToChunk).toHaveBeenCalledTimes(1);
  }

  it("a chunk picked from the search with a pointer leaves the panel open", () => {
    pickChunkFromSearch(1);

    expect(chevron().getAttribute("aria-expanded")).toBe("true");
  });

  it("a chunk picked from the search with a key closes the panel", () => {
    pickChunkFromSearch(0);

    expectDismissed();
  });

  it("a click on the page closes the panel and leaves focus where it is", () => {
    openPanel();
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();

    fireEvent.click(outside);

    expectDismissed();
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it("a click inside the sidebar or a dialog leaves the panel open", () => {
    openPanel();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.append(dialog);

    fireEvent.click(screen.getByRole("tab", { name: "This PR" }));
    fireEvent.click(dialog);

    expect(chevron().getAttribute("aria-expanded")).toBe("true");
    dialog.remove();
  });

  it("Escape inside closes the panel and keeps the stored choice", () => {
    openPanel();
    const tab = screen.getByRole("tab", { name: "This PR" });
    tab.focus();

    fireEvent.keyDown(tab, { key: "Escape" });

    expectDismissed();
    expect(document.activeElement).toBe(chevron());
  });

  it("a picked revision closes the panel and keeps the stored choice", () => {
    const revisions = makeRevisionPlan();
    openPanel({ revisions });
    fireEvent.click(screen.getByRole("tab", { name: "Revisions" }));

    fireEvent.click(screen.getByRole("button", { name: /Revision 2/ }));

    expect(revisions.selectRevision).toHaveBeenCalledWith("b");
    expect(chevron().getAttribute("aria-expanded")).toBe("false");
    expect(readSidebarPreference()).toEqual({
      expanded: true,
      tab: "revisions",
    });
    expect(document.activeElement).toBe(chevron());
  });

  it("closes at once when a key picks a revision", async () => {
    openPanel({ revisions: makeRevisionPlan() });
    await act(waitForFrame);
    fireEvent.click(screen.getByRole("tab", { name: "Revisions" }));

    fireEvent.click(screen.getByRole("button", { name: /Revision 2/ }), {
      detail: 0,
    });

    expect(screen.queryByTestId("revision-list")).toBeNull();
    expect(document.activeElement).toBe(chevron());
  });

  it("slides closed when a pointer picks a revision", async () => {
    openPanel({ revisions: makeRevisionPlan() });
    await act(waitForFrame);
    fireEvent.click(screen.getByRole("tab", { name: "Revisions" }));

    fireEvent.click(screen.getByRole("button", { name: /Revision 2/ }), {
      detail: 1,
    });

    expect(screen.queryByTestId("revision-list")).not.toBeNull();
    expect(chevron().getAttribute("aria-expanded")).toBe("false");
  });

  it("stays open after a pick and a page click where it covers nothing", () => {
    setMediaQueryMatches(SIDEBAR_OVERLAY_QUERY, false);
    renderSidebar();
    fireEvent.click(chevron());

    fireEvent.click(getListRow(), { detail: 1 });
    fireEvent.click(document.body);

    expect(chevron().getAttribute("aria-expanded")).toBe("true");
  });
});

describe("the Revisions tab", () => {
  it("sits after This PR only when the route offers revisions", () => {
    renderSidebar({ revisions: makeRevisionPlan() });
    fireEvent.click(chevron());
    const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent);
    expect(tabs).toEqual(["This PR", "Revisions"]);
    cleanup();

    renderSidebar();
    fireEvent.click(chevron());
    expect(screen.queryByRole("tab", { name: "Revisions" })).toBeNull();
  });

  it("remembers the tab, and falls back to This PR where none is offered", () => {
    writeSidebarPreference({ expanded: true, tab: "revisions" });
    renderSidebar({ revisions: makeRevisionPlan() });
    expect(
      screen
        .getByRole("tab", { name: "Revisions" })
        .getAttribute("aria-selected"),
    ).toBe("true");
    cleanup();

    renderSidebar();
    expect(
      screen
        .getByRole("tab", { name: "This PR" })
        .getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("a row picked from the sheet selects it and closes the sheet", () => {
    const revisions = makeRevisionPlan();
    renderSidebar({ band: "narrow", revisions });
    fireEvent.click(
      within(screen.getByTestId("sidebar-bar")).getByRole("button", {
        name: /sidebar/,
      }),
    );
    fireEvent.click(screen.getByRole("tab", { name: "Revisions" }));
    fireEvent.click(screen.getByRole("button", { name: /Revision 2/ }));
    expect(revisions.selectRevision).toHaveBeenCalledWith("b");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("focus after a revision pick", () => {
  it("returns to the new current row once the next brief is live", () => {
    const { view, renderTree, selectRevision } =
      renderSwitchingSidebar("desktop");
    fireEvent.click(chevron());
    fireEvent.click(screen.getByRole("tab", { name: "Revisions" }));
    fireEvent.click(screen.getByRole("button", { name: /Revision 2/ }));
    expect(selectRevision).toHaveBeenCalledWith("b");

    view.rerender(renderTree("b", true));
    const picked = screen.getByRole("button", { name: /Revision 2/ });
    expect(document.activeElement).not.toBe(picked);

    view.rerender(renderTree("b", false));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /Revision 2/ }),
    );
  });

  it("returns to the chevron when the pick closed a panel on the story", () => {
    setMediaQueryMatches(SIDEBAR_OVERLAY_QUERY, true);
    const { view, renderTree } = renderSwitchingSidebar("desktop");
    fireEvent.click(chevron());
    fireEvent.click(screen.getByRole("tab", { name: "Revisions" }));
    fireEvent.click(screen.getByRole("button", { name: /Revision 2/ }));

    view.rerender(renderTree("b", true));
    view.rerender(renderTree("b", false));

    expect(chevron().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(chevron());
  });

  it("returns to the chevron while the picked panel still slides out", async () => {
    setMediaQueryMatches(SIDEBAR_OVERLAY_QUERY, true);
    const { view, renderTree } = renderSwitchingSidebar("desktop");
    await act(waitForFrame);
    fireEvent.click(chevron());
    fireEvent.click(screen.getByRole("tab", { name: "Revisions" }));
    fireEvent.click(screen.getByRole("button", { name: /Revision 2/ }), {
      detail: 1,
    });

    view.rerender(renderTree("b", true));
    view.rerender(renderTree("b", false));

    expect(screen.queryByTestId("revision-list")).not.toBeNull();
    expect(document.activeElement).toBe(chevron());
  });

  it("returns to the bar chevron on the narrow band", () => {
    const { view, renderTree } = renderSwitchingSidebar("narrow");
    const bar = () => screen.getByTestId("sidebar-bar");
    fireEvent.click(within(bar()).getByRole("button", { name: /sidebar/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Revisions" }));
    fireEvent.click(screen.getByRole("button", { name: /Revision 2/ }));

    view.rerender(renderTree("b", false));
    expect(document.activeElement).toBe(
      within(bar()).getByRole("button", { name: /sidebar/ }),
    );
  });

  it("closes the sheet on a brief change and returns to the chevron", () => {
    const { view, renderTree } = renderSwitchingSidebar("narrow");
    const bar = () => screen.getByTestId("sidebar-bar");
    fireEvent.click(within(bar()).getByRole("button", { name: /sidebar/ }));
    expect(screen.getByRole("dialog")).toBeTruthy();

    view.rerender(renderTree("b", false));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(
      within(bar()).getByRole("button", { name: /sidebar/ }),
    );
  });

  it("leaves focus alone when no revision was picked", () => {
    const { view, renderTree } = renderSwitchingSidebar("desktop");
    const outside = screen.getByTestId("outside-toggle");
    outside.focus();
    view.rerender(renderTree("b", false));
    expect(document.activeElement).toBe(outside);
  });
});

describe("Sidebar below the tablet breakpoint", () => {
  function chevronNarrow(): HTMLElement {
    return within(screen.getByTestId("sidebar-bar")).getByRole("button", {
      name: /sidebar/,
    });
  }

  it("renders the bar inside the landmark with no sheet", () => {
    renderSidebar({ band: "narrow" });
    const aside = screen.getByRole("complementary", { name: "Sidebar" });
    expect(aside.getAttribute("data-variant")).toBe("narrow");
    expect(screen.getByTestId("sidebar-bar")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("keeps the bar mounted on phones, where CSS hides it", () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    renderSidebar({ band: "narrow" });

    expect(screen.getByTestId("sidebar-bar")).toBeTruthy();
  });

  it("the chevron opens the sheet on the active tab, Escape returns focus", () => {
    const windowListener = vi.fn();
    window.addEventListener("keydown", windowListener);
    renderSidebar({ band: "narrow" });

    fireEvent.click(chevronNarrow());

    const dialog = screen.getByRole("dialog", { name: "Sidebar" });
    const tab = screen.getByRole("tab", { name: "This PR" });
    expect(document.activeElement).toBe(tab);
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.keyDown(dialog, { key: "Escape" });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(chevronNarrow());
    expect(document.body.style.overflow).toBe("");
    expect(windowListener).not.toHaveBeenCalled();
    window.removeEventListener("keydown", windowListener);
  });

  it("leaves focus with a reader who moved on while the sheet left", () => {
    renderSidebar({ band: "narrow" });
    fireEvent.click(chevronNarrow());
    const dialog = screen.getByRole("dialog", { name: "Sidebar" });
    const blurred = vi.fn();

    const control = moveFocusOnDuringSheetExit(
      () => fireEvent.keyDown(dialog, { key: "Escape" }),
      blurred,
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(blurred).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(control);
  });

  it("the scrim and the chevron close the sheet back to the chevron", () => {
    renderSidebar({ band: "narrow" });
    fireEvent.click(chevronNarrow());
    fireEvent.click(
      screen.getAllByRole("button", { name: "Collapse sidebar" })[0]!,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(chevronNarrow());

    fireEvent.click(chevronNarrow());
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(chevronNarrow());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a jump from the sheet collapses it and returns focus by input kind", () => {
    const jumpToGroup = vi.fn();
    const jumpToGroupHeading = vi.fn();
    renderSidebar({ band: "narrow", jumpToGroup, jumpToGroupHeading });
    const rowName = firstGroup.group.title || firstGroup.group.summary;

    fireEvent.click(chevronNarrow());
    fireEvent.click(screen.getByRole("button", { name: new RegExp(rowName) }), {
      detail: 1,
    });
    expect(jumpToGroup).toHaveBeenCalledWith(firstGroup.id);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(chevronNarrow());

    fireEvent.click(chevronNarrow());
    fireEvent.click(screen.getByRole("button", { name: new RegExp(rowName) }), {
      detail: 0,
    });
    expect(jumpToGroupHeading).toHaveBeenCalledWith(firstGroup.id);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a chunk row jump hands focus to the chunk only by keyboard", () => {
    const jumpToChunk = vi.fn();
    renderSidebar({ band: "narrow", jumpToChunk });
    const chunk = firstGroup.chunks[0];
    if (chunk === undefined) {
      throw new Error("fixture group has no chunk");
    }
    function getChunkRow(): HTMLElement {
      const sheet = screen.getByTestId("sidebar-sheet");
      const row = within(sheet)
        .getAllByRole("button")
        .find((button) => button.textContent?.includes("leak.ts"));
      if (row === undefined) {
        throw new Error("no chunk row");
      }
      return row;
    }

    fireEvent.click(chevronNarrow());
    fireEvent.click(getChunkRow(), { detail: 1 });
    expect(jumpToChunk).toHaveBeenLastCalledWith(chunk.id, false);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(chevronNarrow());

    fireEvent.click(chevronNarrow());
    fireEvent.click(getChunkRow(), { detail: 0 });
    expect(jumpToChunk).toHaveBeenLastCalledWith(chunk.id, true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a close the sidebar did not start still returns focus to the chevron", () => {
    renderSidebar({ band: "narrow" });
    fireEvent.click(chevronNarrow());
    expect(document.activeElement).toBe(
      screen.getByRole("tab", { name: "This PR" }),
    );

    fireEvent.click(screen.getByTestId("outside-toggle"));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(chevronNarrow());
  });

  it("centres the chunk being read when This PR follows Revisions", () => {
    const scrollIntoView = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(noop);
    renderSidebar(
      { band: "narrow", jumpToChunk: vi.fn(), revisions: makeRevisionPlan() },
      firstGroup.id,
    );
    fireEvent.click(chevronNarrow());
    fireEvent.click(screen.getByRole("tab", { name: "Revisions" }));
    scrollIntoView.mockClear();

    fireEvent.click(screen.getByRole("tab", { name: "This PR" }));

    const currentRow = screen
      .getByTestId("sidebar-sheet")
      .querySelector(`${CHUNK_ROW_SELECTOR}[aria-current="true"]`);
    expect(currentRow).not.toBeNull();
    const rowScrolls = scrollIntoView.mock.contexts.filter(
      (scrolled) =>
        scrolled instanceof Element && scrolled.hasAttribute("data-chunk-row"),
    );
    expect(rowScrolls).toEqual([currentRow]);
  });

  it("never writes the sheet state", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    renderSidebar({ band: "narrow" });
    fireEvent.click(chevronNarrow());
    fireEvent.click(chevronNarrow());
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe("the split view control", () => {
  it("offers the unified view, turned a quarter, while split", () => {
    renderSidebar({ diffView: DiffViews.SPLIT });
    const control = screen.getByRole("button", {
      name: "Switch to unified view",
    });
    expect(control.getAttribute("data-target")).toBe("unified");
    const columns = control.querySelector('[data-icon="columns"]');
    expect(columns?.getAttribute("data-rotation")).toBe("90");
  });

  it("offers the split view, upright, while unified", () => {
    renderSidebar();
    const control = screen.getByRole("button", {
      name: "Switch to split view",
    });
    expect(control.getAttribute("data-target")).toBe("split");
    const columns = control.querySelector('[data-icon="columns"]');
    expect(columns?.hasAttribute("data-rotation")).toBe(false);
  });

  it("asks for the other view on click", () => {
    const toggleDiffView = vi.fn();
    renderSidebar({ toggleDiffView });

    fireEvent.click(screen.getByTestId("sidebar-diff-view"));

    expect(toggleDiffView).toHaveBeenCalledTimes(1);
  });

  it("stays out of the foot where rows cannot split", () => {
    renderSidebar({ diffToggleWired: false });
    expect(screen.queryByTestId("sidebar-diff-view")).toBeNull();
  });
});

describe("Sidebar tab content that cannot render", () => {
  const failedHeading = "This tab could not be shown";

  beforeEach(() => {
    // React reports a caught render error on the console; that is the path under test.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    tabFault.thisPr = false;
    tabFault.revisions = false;
    vi.restoreAllMocks();
  });

  function openSheet(): HTMLElement {
    fireEvent.click(
      within(screen.getByTestId("sidebar-bar")).getByRole("button", {
        name: /sidebar/,
      }),
    );
    return screen.getByRole("dialog", { name: "Sidebar" });
  }

  it("names the panel's failure and keeps the column", () => {
    tabFault.thisPr = true;
    renderSidebar();

    fireEvent.click(chevron());

    expect(
      screen.getByRole("heading", { level: 2, name: failedHeading }),
    ).toBeTruthy();
    expect(
      screen.getByRole("navigation", { name: "Change groups" }),
    ).toBeTruthy();
    expect(screen.getByRole("tab", { name: "This PR" })).toBeTruthy();
  });

  it("shows This PR again once a tab switch clears its failure", () => {
    tabFault.thisPr = true;
    renderSidebar({ revisions: makeRevisionPlan() });
    fireEvent.click(chevron());
    expect(screen.getByRole("heading", { name: failedHeading })).toBeTruthy();

    tabFault.thisPr = false;
    fireEvent.click(screen.getByRole("tab", { name: "Revisions" }));
    fireEvent.click(screen.getByRole("tab", { name: "This PR" }));

    expect(within(screen.getByRole("tabpanel")).getByRole("list")).toBeTruthy();
    expect(screen.queryByTestId("failure-block")).toBeNull();
  });

  it("names a failed Revisions panel and keeps the tabs usable", () => {
    tabFault.revisions = true;
    renderSidebar({ revisions: makeRevisionPlan() });
    fireEvent.click(chevron());

    fireEvent.click(screen.getByRole("tab", { name: "Revisions" }));
    expect(
      screen.getByRole("heading", { level: 2, name: failedHeading }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "This PR" }));
    expect(within(screen.getByRole("tabpanel")).getByRole("list")).toBeTruthy();
  });

  it("names the sheet's failure and keeps the sheet and the bar", () => {
    tabFault.thisPr = true;
    renderSidebar({ band: "narrow" });

    const sheet = openSheet();

    expect(
      within(sheet).getByRole("heading", { level: 2, name: failedHeading }),
    ).toBeTruthy();
    expect(within(sheet).getByRole("tab", { name: "This PR" })).toBeTruthy();
    expect(screen.getByTestId("sidebar-bar")).toBeTruthy();
  });

  it("shows the sheet's This PR again once a tab switch clears it", () => {
    tabFault.thisPr = true;
    renderSidebar({ band: "narrow", revisions: makeRevisionPlan() });
    const sheet = openSheet();
    expect(
      within(sheet).getByRole("heading", { name: failedHeading }),
    ).toBeTruthy();

    tabFault.thisPr = false;
    fireEvent.click(within(sheet).getByRole("tab", { name: "Revisions" }));
    fireEvent.click(within(sheet).getByRole("tab", { name: "This PR" }));

    expect(
      within(within(sheet).getByRole("tabpanel")).getByRole("list"),
    ).toBeTruthy();
    expect(within(sheet).queryByTestId("failure-block")).toBeNull();
  });

  it("names a failed sheet Revisions panel and keeps the tabs usable", () => {
    tabFault.revisions = true;
    renderSidebar({ band: "narrow", revisions: makeRevisionPlan() });
    const sheet = openSheet();

    fireEvent.click(within(sheet).getByRole("tab", { name: "Revisions" }));
    expect(
      within(sheet).getByRole("heading", { level: 2, name: failedHeading }),
    ).toBeTruthy();

    fireEvent.click(within(sheet).getByRole("tab", { name: "This PR" }));
    expect(
      within(within(sheet).getByRole("tabpanel")).getByRole("list"),
    ).toBeTruthy();
  });
});
