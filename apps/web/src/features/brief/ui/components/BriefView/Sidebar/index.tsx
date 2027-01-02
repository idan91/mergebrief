import type { Inventory } from "../../ChangeInventory/types";
import { useTranslation } from "react-i18next";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type KeyboardEvent,
} from "react";

import { hasReaderFocusedElsewhere } from "@web/components/BottomSheet/utils";
import { DiffViewSwitch } from "@web/components/DiffRows/DiffViewSwitch";
import type { DiffView } from "@web/components/DiffRows/types";
import { flipDiffView } from "@web/components/DiffRows/utils";
import { IconButton } from "@web/components/IconButton";
import { Tabs } from "@web/components/Tabs";
import { TabsVariants } from "@web/components/Tabs/types";
import { useMobileViewport } from "@web/hooks/useMobileViewport";
import { isFocusLost } from "@web/utils/main-content";
import { isInsideMenuOrDialog } from "@web/utils/overlay-target";
import {
  ViewportBands,
  type ViewportBand,
} from "@web/hooks/useViewportBoundary";
import type { RevisionTimelinePlan } from "../../../../model/types";
import type { GroupView } from "../../../../model/utils/view-model";
import type { ShownButtonRef } from "../hooks/usePhoneChrome";
import { useReadingPosition } from "../reading/reading-position";
import { SIDEBAR_PANEL_ID } from "./consts";
import { GroupLines } from "./GroupLines";
import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import { NarrowBar } from "./NarrowBar";
import { Sheet } from "./Sheet";
import { Revisions } from "./Tabs/Revisions";
import { ThisPr } from "./Tabs/ThisPr";
import {
  SidebarTabs,
  type JumpChunkFromSidebar,
  type JumpFromSidebar,
} from "./types";
import type { SidebarState } from "./useSidebarState";
import { isSidebarTab, resolveShownTab } from "./utils";
import { RegionBoundary } from "@web/components/RegionBoundary";
import styles from "./Sidebar.module.scss";

export interface SidebarProps {
  inventory?: Inventory | undefined;
  groups: GroupView[];
  jumpToGroup: (groupId: string) => void;
  /** The keyboard scroll to target: scrolls to and focuses the group heading. */
  jumpToGroupHeading: (groupId: string) => void;
  /**
   * Scrolls a chunk's header under the sticky stack, for the Sidebar sheet's rows;
   * `focus` lands focus on the card once the scroll finds it.
   */
  jumpToChunk?: ((chunkId: string, focus: boolean) => void) | undefined;
  scrollToTop: () => void;
  groupThreadCounts?: ReadonlyMap<string, number> | undefined;
  state: SidebarState;
  band: ViewportBand;
  /** A revision load is pending: the aside goes inert with the content. */
  pending: boolean;
  toggleShortcuts: () => void;
  /** Rows unified or paired per hunk; the foot control toggles it. */
  diffView: DiffView;
  /** Absent where rows cannot split; the control stays out of the foot. */
  toggleDiffView?: (() => void) | undefined;
  /** The PR's revisions and the route's way to one; absent hides the tab. */
  revisions?: RevisionTimelinePlan | undefined;
  /** The phone bar's indicator, which opens the Sidebar sheet and takes focus back from it. */
  sheetTriggerRef?: ShownButtonRef | undefined;
}

/**
 * The Brief page's Sidebar: on desktop a right-edge column holding the group
 * lines, the expand control and the page's small utilities, plus the tabs
 * while expanded; below the tablet breakpoint a bottom bar and a sheet.
 * Rendered after `<main>` so the content comes first in the tab order.
 */
export function Sidebar({
  inventory,
  groups,
  jumpToGroup,
  jumpToGroupHeading,
  jumpToChunk,
  scrollToTop,
  groupThreadCounts,
  state,
  band,
  pending,
  toggleShortcuts,
  diffView,
  toggleDiffView,
  revisions,
  sheetTriggerRef,
}: SidebarProps) {
  const { t } = useTranslation();
  const mobile = useMobileViewport();
  const otherDiffView = flipDiffView(diffView);
  const activeGroupId = useReadingPosition(
    (position) => position.activeGroupId,
  );
  const chevronRef = useRef<HTMLButtonElement | null>(null);
  const triggerRef =
    mobile && sheetTriggerRef !== undefined ? sheetTriggerRef : chevronRef;
  const currentRevisionRef = useRef<HTMLButtonElement | null>(null);
  const asideRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const { expanded, panelShown, coversStory, dismiss } = state;
  const narrow = band === ViewportBands.NARROW;
  const wasShown = useRef(panelShown);
  const holdsFocus = useRef(false);

  // A panel that slides out is inert from the moment it starts to close.
  // Focus inside it would drop to the body, so it goes to the chevron first.
  useLayoutEffect(() => {
    const leavesFocus =
      !expanded && panelRef.current?.contains(document.activeElement) === true;
    if (leavesFocus) {
      triggerRef.current?.focus();
    }
  }, [expanded, triggerRef]);

  // A close the Sidebar did not start (S, a pick, a click on the page)
  // unmounts the focused control, at once or when the slide ends; focus
  // comes back to the chevron rather than dropping to the body. Only when
  // the aside held focus: a body-focused S must not summon the callout.
  useEffect(() => {
    const hidden = wasShown.current && !panelShown;
    wasShown.current = panelShown;
    const closedWithFocus = hidden && holdsFocus.current;
    if (!closedWithFocus) {
      return;
    }

    if (isFocusLost(document.activeElement)) {
      triggerRef.current?.focus();
    }
  }, [panelShown, triggerRef]);

  // While the panel lies on the story, a click on the page behind it closes
  // it. Capture: a control that stops its own click still counts.
  useEffect(() => {
    if (!coversStory) {
      return;
    }
    const closeFromPage = (event: MouseEvent) => {
      const inside =
        event.target instanceof Node &&
        asideRef.current?.contains(event.target) === true;
      const keepsPanel = inside || isInsideMenuOrDialog(event.target);
      if (keepsPanel) {
        return;
      }
      dismiss();
    };
    document.addEventListener("click", closeFromPage, { capture: true });
    return () =>
      document.removeEventListener("click", closeFromPage, { capture: true });
  }, [coversStory, dismiss]);

  // A keyboard jump moves focus to the story, where a panel lying on it could
  // hide what has focus. A pointer jump leaves the panel for the next pick.
  const { dismissInstantly } = state;
  const uncoverKeyboardJump = useCallback(
    (byKeyboard: boolean) => {
      const hidesFocus = byKeyboard && coversStory;
      if (hidesFocus) {
        dismissInstantly();
      }
    },
    [coversStory, dismissInstantly],
  );

  const trackFocus = {
    onFocus: () => {
      holdsFocus.current = true;
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        holdsFocus.current = false;
      }
    },
  };

  // A pointer click keeps focus put; keyboard and AT activation land on the heading.
  const selectTab = (value: string) => {
    if (isSidebarTab(value)) {
      state.selectTab(value);
    }
  };

  const jumpFromSidebar: JumpFromSidebar = (groupId, event) => {
    if (narrow) {
      state.collapse();
    }
    uncoverKeyboardJump(event.detail === 0);
    if (event.detail !== 0) {
      jumpToGroup(groupId);
      if (narrow) {
        triggerRef.current?.focus();
      }
      return;
    }
    jumpToGroupHeading(groupId);
  };

  const jumpInventoryChunk = useCallback<JumpChunkFromSidebar>(
    (id, event) => {
      const byKeyboard = event.detail === 0;
      uncoverKeyboardJump(byKeyboard);
      jumpToChunk?.(id, byKeyboard);
    },
    [jumpToChunk, uncoverKeyboardJump],
  );
  const jumpChunkFromSheet: JumpChunkFromSidebar = (chunkId, event) => {
    state.collapse();
    const byKeyboard = event.detail === 0;
    jumpToChunk?.(chunkId, byKeyboard);
    if (!byKeyboard) {
      triggerRef.current?.focus();
    }
  };
  const sheetChunkJump =
    jumpToChunk === undefined ? undefined : jumpChunkFromSheet;

  const collapseToChevron = () => {
    state.collapse();
    if (!hasReaderFocusedElsewhere()) {
      triggerRef.current?.focus();
    }
  };

  const collapseToChevronInstantly = () => {
    state.collapseInstantly();
    triggerRef.current?.focus();
  };

  // A revision pick loads another brief, so a panel lying on the story closes
  // and keeps the stored choice; a panel beside the story stays.
  const afterPanelRevision = (byKeyboard: boolean) => {
    if (!coversStory) {
      return;
    }
    if (byKeyboard) {
      dismissInstantly();
    } else {
      dismiss();
    }
    triggerRef.current?.focus();
  };
  const shownTab = resolveShownTab(state.tab, revisions !== undefined);
  const { requestRevisionRefocus, takeRevisionRefocus } = state;
  const revisionPlan =
    revisions === undefined
      ? undefined
      : {
          view: revisions.view,
          selectRevision: (key: string) => {
            requestRevisionRefocus();
            revisions.selectRevision(key);
          },
        };

  // A pick remounts this aside with the next brief, and the aside is inert
  // while it loads, so the picked control is gone either way. Once the aside
  // is live again, focus goes back where the reviewer was: the new current
  // row while the panel is open on it, the chevron where the pick closed the
  // sheet or the panel, a panel still sliding out included.
  useEffect(() => {
    if (pending || !takeRevisionRefocus()) {
      return;
    }
    const currentRow = currentRevisionRef.current;
    const rowTakesFocus =
      currentRow !== null && currentRow.closest("[inert]") === null;
    const target = rowTakesFocus ? currentRow : triggerRef.current;
    target?.focus();
  }, [pending, takeRevisionRefocus, triggerRef]);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || !expanded) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    if (coversStory) {
      dismissInstantly();
      triggerRef.current?.focus();
      return;
    }
    collapseToChevronInstantly();
  };

  const chevronLabel = expanded
    ? t("brief.sidebar.collapse")
    : t("brief.sidebar.expand");

  if (narrow) {
    return (
      // The keydown is the sheet's Escape, not an interaction of its own.
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
      <aside
        aria-label={t("brief.sidebar.ariaLabel")}
        className={styles["sidebar"]}
        data-state={expanded ? "expanded" : "collapsed"}
        data-testid="sidebar"
        data-variant="narrow"
        inert={pending || undefined}
        onBlur={trackFocus.onBlur}
        onFocus={trackFocus.onFocus}
        onKeyDown={handleKeyDown}
      >
        {expanded ? (
          <Sheet
            inventory={inventory}
            activeGroupId={activeGroupId}
            close={collapseToChevron}
            groupThreadCounts={groupThreadCounts}
            groups={groups}
            jumpToGroup={jumpFromSidebar}
            jumpToChunk={sheetChunkJump}
            afterRevision={collapseToChevron}
            revisions={revisionPlan}
            selectTab={state.selectTab}
            tab={shownTab}
          />
        ) : null}
        <NarrowBar
          activeGroupId={activeGroupId}
          chevronRef={chevronRef}
          expanded={expanded}
          groups={groups}
          jumpToGroup={jumpToGroup}
          scrollToTop={scrollToTop}
          toggle={state.toggle}
          toggleShortcuts={toggleShortcuts}
        />
      </aside>
    );
  }

  return (
    // The keydown is the disclosure's Escape, not an interaction of its own:
    // the aside only collapses and re-homes focus among its own controls.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <aside
      aria-label={t("brief.sidebar.ariaLabel")}
      className={styles["sidebar"]}
      data-state={expanded ? "expanded" : "collapsed"}
      data-testid="sidebar"
      data-variant="desktop"
      inert={pending || undefined}
      ref={asideRef}
      onBlur={trackFocus.onBlur}
      onFocus={trackFocus.onFocus}
      onKeyDown={handleKeyDown}
    >
      <div className={styles["column"]}>
        <div className={styles["head"]}>
          <IconButton
            aria-controls={SIDEBAR_PANEL_ID}
            aria-expanded={expanded}
            callout={expanded ? "bottom-end" : "left"}
            label={chevronLabel}
            ref={chevronRef}
            size="md"
            onClick={state.toggle}
          >
            <Icon
              name={IconNames.CARET_DOWN}
              rotation={
                expanded ? IconRotations.THREE_QUARTERS : IconRotations.QUARTER
              }
              size={IconSizes.MD}
            />
          </IconButton>
        </div>
        <GroupLines
          activeGroupId={activeGroupId}
          groupThreadCounts={groupThreadCounts}
          groups={groups}
          jumpToGroup={jumpFromSidebar}
        />
        <div className={styles["foot"]}>
          <IconButton
            callout="left"
            label={t("brief.sidebar.scrollToTop")}
            size="md"
            onClick={scrollToTop}
          >
            <Icon name={IconNames.ARROW_UP} size={IconSizes.MD} />
          </IconButton>
          {toggleDiffView === undefined ? null : (
            <DiffViewSwitch
              target={otherDiffView}
              testId="sidebar-diff-view"
              onToggle={toggleDiffView}
            />
          )}
          <IconButton
            callout="left"
            className={styles["shortcutsTrigger"]}
            label={t("brief.screen.ariaLabelShortcuts")}
            size="md"
            onClick={toggleShortcuts}
          >
            ?
          </IconButton>
        </div>
      </div>
      <div
        className={styles["panel"]}
        hidden={!state.panelShown}
        id={SIDEBAR_PANEL_ID}
        inert={!expanded || undefined}
        ref={panelRef}
      >
        {state.panelShown ? (
          <Tabs
            variant={TabsVariants.SEGMENTED}
            value={shownTab}
            onValueChange={selectTab}
          >
            <Tabs.List
              className={styles["tabList"]}
              label={t("brief.sidebar.tabs.ariaLabel")}
            >
              <Tabs.Tab value={SidebarTabs.THIS_PR}>
                {t("brief.sidebar.tabs.thisPr")}
              </Tabs.Tab>
              {revisionPlan === undefined ? null : (
                <Tabs.Tab value={SidebarTabs.REVISIONS}>
                  {t("brief.sidebar.tabs.revisions")}
                </Tabs.Tab>
              )}
            </Tabs.List>
            <Tabs.Panel value={SidebarTabs.THIS_PR}>
              <RegionBoundary
                failureClassName={styles["failure"]}
                heading={<h2>{t("brief.sidebar.renderFailed")}</h2>}
                holdsServerFailure
                resetKey={shownTab}
              >
                <ThisPr
                  inventory={inventory}
                  jumpToInventoryChunk={jumpInventoryChunk}
                  activeGroupId={activeGroupId}
                  groupThreadCounts={groupThreadCounts}
                  groups={groups}
                  jumpToGroup={jumpFromSidebar}
                />
              </RegionBoundary>
            </Tabs.Panel>
            {revisionPlan === undefined ? null : (
              <Tabs.Panel value={SidebarTabs.REVISIONS}>
                <RegionBoundary
                  failureClassName={styles["failure"]}
                  heading={<h2>{t("brief.sidebar.renderFailed")}</h2>}
                  holdsServerFailure
                  resetKey={shownTab}
                >
                  <Revisions
                    afterActivate={afterPanelRevision}
                    currentRowRef={currentRevisionRef}
                    plan={revisionPlan}
                  />
                </RegionBoundary>
              </Tabs.Panel>
            )}
          </Tabs>
        ) : null}
      </div>
    </aside>
  );
}
