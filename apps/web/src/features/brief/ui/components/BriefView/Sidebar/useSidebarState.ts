import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  ViewportBands,
  type ViewportBand,
} from "@web/hooks/useViewportBoundary";
import { prefersReducedMotion } from "@web/utils/motion";
import {
  SIDEBAR_OVERLAY_QUERY,
  SIDEBAR_SLIDE_IN_MS,
  SIDEBAR_SLIDE_OUT_MS,
} from "./consts";
import {
  migrateLegacySidebarPreference,
  readSidebarOverlayHint,
  readSidebarPreference,
  resolveShownPreference,
  writeSidebarOverlayHint,
  writeSidebarPreference,
} from "./storage";
import {
  SidebarSlides,
  type SidebarPreference,
  type SidebarSlide,
  type SidebarTab,
} from "./types";

export interface SidebarState {
  expanded: boolean;
  tab: SidebarTab;
  /** The panel keeps its content while it slides out. */
  panelShown: boolean;
  /**
   * The slide that is running, absent at rest. A keyboard change, reduced
   * motion and the first paint never slide.
   */
  slide: SidebarSlide | undefined;
  toggle: () => void;
  toggleInstantly: () => void;
  expand: () => void;
  collapse: () => void;
  collapseInstantly: () => void;
  /** The expanded desktop panel lies on top of the story right now. */
  coversStory: boolean;
  /** Closes the panel and leaves the stored preference as it is. */
  dismiss: () => void;
  dismissInstantly: () => void;
  selectTab: (tab: SidebarTab) => void;
  /** Marks a revision pick: the next brief's sidebar takes focus back. */
  requestRevisionRefocus: () => void;
  /** Answers the mark, or a brief change that closed the sheet, and clears it. */
  takeRevisionRefocus: () => boolean;
}

function subscribeToOverlay(onChange: () => void): () => void {
  const overlay = window.matchMedia(SIDEBAR_OVERLAY_QUERY);
  overlay.addEventListener("change", onChange);
  return () => overlay.removeEventListener("change", onChange);
}

function readOverlay(): boolean {
  return window.matchMedia(SIDEBAR_OVERLAY_QUERY).matches;
}

function readServerOverlay(): boolean {
  return false;
}

/**
 * The sidebar's state for the current viewport band. On desktop `expanded`
 * is the stored preference, except that a load where the panel would overlay
 * the story starts it collapsed without writing, and stays so until toggled.
 * A dismissal closes it the same way: shown collapsed, stored as it was.
 * Narrow keeps the sheet's open state for the session only, always starting
 * closed, and writes just the tab. Hiding force-collapses the sheet but
 * leaves the stored preference untouched; on desktop the caller derives hidden
 * from `expanded`. A brief change closes the sheet and returns focus.
 */
export function useSidebarState(
  band: ViewportBand,
  visible: boolean,
  briefId: string,
  compact = false,
): SidebarState {
  // Both first renders read the cookie, so the server draws the sidebar the
  // way the reader left it and hydration agrees with it.
  const [storedAtFirstRender] = useState<SidebarPreference>(
    readSidebarPreference,
  );
  const [preference, setPreference] = useState<SidebarPreference>(() =>
    resolveShownPreference(storedAtFirstRender, readSidebarOverlayHint()),
  );
  const latest = useRef(preference);
  // What the cookie holds: it differs from `latest` only while a load in the
  // overlay range, or a dismissal, keeps a stored open sidebar collapsed.
  const stored = useRef(storedAtFirstRender);
  // False until a frame after the stored preference is applied, so the first
  // paint never slides.
  const [motionReady, setMotionReady] = useState(false);
  // Tagged with the brief it opened on, so another brief reads it closed.
  const [sheetOpenFor, setSheetOpenFor] = useState<string | undefined>(
    undefined,
  );
  const [sliding, setSliding] = useState(false);
  const [lastBand, setLastBand] = useState(band);
  const [lastVisible, setLastVisible] = useState(visible);
  const [sheetClosedByBrief, setSheetClosedByBrief] = useState(false);
  // Changes borrows the compact controls without changing the Full brief layout.
  const [lastCompact, setLastCompact] = useState(compact);
  const [compactTab, setCompactTab] = useState<SidebarTab>();
  const temporary = compact || band === ViewportBands.NARROW;
  const sheetOpen = sheetOpenFor === briefId;

  // Crossing the breakpoint, or the sidebar leaving and returning, starts
  // from a closed sheet: a modal never reopens on its own.
  const layoutChanged =
    lastBand !== band || lastVisible !== visible || lastCompact !== compact;
  if (layoutChanged) {
    setLastCompact(compact);
    setCompactTab(undefined);
    setLastBand(band);
    setLastVisible(visible);
    setSheetOpenFor(undefined);
  }

  // A tag left by the brief before reads closed already; clearing it keeps
  // a return to that brief closed, and the next brief's sidebar takes focus.
  const sheetLeftOnEarlierBrief =
    sheetOpenFor !== undefined && sheetOpenFor !== briefId;
  if (sheetLeftOnEarlierBrief) {
    setSheetOpenFor(undefined);
    setSheetClosedByBrief(true);
  }

  // Before paint: the real viewport corrects a first render that went by the
  // last load's, and a preference from before the cookie is adopted.
  useLayoutEffect(() => {
    const read = migrateLegacySidebarPreference() ?? stored.current;
    const overlaysStory = window.matchMedia(SIDEBAR_OVERLAY_QUERY).matches;
    writeSidebarOverlayHint(overlaysStory);
    const shown = resolveShownPreference(read, overlaysStory);
    const unchanged =
      shown.expanded === latest.current.expanded &&
      shown.tab === latest.current.tab;
    stored.current = read;
    if (!unchanged) {
      latest.current = shown;
      setPreference(shown);
    }

    const frame = window.requestAnimationFrame(() => setMotionReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const update = useCallback((patch: Partial<SidebarPreference>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    stored.current = { ...stored.current, ...patch };
    setPreference(next);
    writeSidebarPreference(stored.current);
  }, []);

  const setExpanded = useCallback(
    (expanded: boolean, instantly = false) => {
      if (temporary) {
        setSheetOpenFor(expanded ? briefId : undefined);
        return;
      }

      setSliding(motionReady && !instantly && !prefersReducedMotion());
      update({ expanded });
    },
    [briefId, motionReady, temporary, update],
  );

  const dismissPanel = useCallback(
    (instantly: boolean) => {
      if (temporary) {
        setSheetOpenFor(undefined);
        return;
      }
      if (!latest.current.expanded) {
        return;
      }

      const slides = motionReady && !instantly && !prefersReducedMotion();
      setSliding(slides);
      const next = { ...latest.current, expanded: false };
      latest.current = next;
      setPreference(next);
    },
    [motionReady, temporary],
  );

  const expanded = temporary ? sheetOpen : preference.expanded;
  const overlaysStory = useSyncExternalStore(
    subscribeToOverlay,
    readOverlay,
    readServerOverlay,
  );

  useEffect(() => {
    if (!sliding) {
      return;
    }
    const slideEnd = window.setTimeout(
      () => setSliding(false),
      expanded ? SIDEBAR_SLIDE_IN_MS : SIDEBAR_SLIDE_OUT_MS,
    );
    return () => window.clearTimeout(slideEnd);
  }, [expanded, sliding]);

  const readNextExpanded = useCallback(
    () => !(temporary ? sheetOpen : latest.current.expanded),
    [temporary, sheetOpen],
  );
  const toggle = useCallback(
    () => setExpanded(readNextExpanded()),
    [readNextExpanded, setExpanded],
  );
  const toggleInstantly = useCallback(
    () => setExpanded(readNextExpanded(), true),
    [readNextExpanded, setExpanded],
  );
  const expand = useCallback(() => setExpanded(true), [setExpanded]);
  const collapse = useCallback(() => setExpanded(false), [setExpanded]);
  const collapseInstantly = useCallback(
    () => setExpanded(false, true),
    [setExpanded],
  );
  const dismiss = useCallback(() => dismissPanel(false), [dismissPanel]);
  const dismissInstantly = useCallback(
    () => dismissPanel(true),
    [dismissPanel],
  );
  const selectTab = useCallback((tab: SidebarTab) => update({ tab }), [update]);

  // A ref, not state: the screen keys the Sidebar per brief, and only this
  // hook outlives the remount a revision pick causes.
  const revisionRefocus = useRef(false);
  const requestRevisionRefocus = useCallback(() => {
    revisionRefocus.current = true;
  }, []);
  const takeRevisionRefocus = useCallback(() => {
    const due = revisionRefocus.current || sheetClosedByBrief;
    revisionRefocus.current = false;
    setSheetClosedByBrief(false);
    return due;
  }, [sheetClosedByBrief]);

  const panelShown = expanded || sliding;
  const slideDirection = expanded ? SidebarSlides.IN : SidebarSlides.OUT;
  const coversStory = !temporary && visible && expanded && overlaysStory;
  return {
    expanded,
    panelShown,
    slide: sliding ? slideDirection : undefined,
    tab: compactTab ?? preference.tab,
    toggle,
    toggleInstantly,
    expand,
    collapse,
    collapseInstantly,
    coversStory,
    dismiss,
    dismissInstantly,
    selectTab: compact ? setCompactTab : selectTab,
    requestRevisionRefocus,
    takeRevisionRefocus,
  };
}
