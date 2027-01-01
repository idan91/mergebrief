// Inside the Changes Only pane, a switch that swaps the netted-out comparison
// summary for the raw diff of the SAME span. The toggle is ephemeral: the
// parent keys this component by the span descriptor, so switching the comparison
// or revision resets it to off. The span diff is fetched when the toggle
// first opens.
import { useTranslation } from "react-i18next";
import { formatDisplayPath } from "brief-core/hidden-chars";
import { ToolbarButton } from "@web/components/ToolbarButton";
import {
  getComposerHost,
  useReviewActions,
  useReviewFlow,
} from "@web/features/review/session";
import { useQuery } from "@tanstack/react-query";
import {
  type ReactNode,
  type RefObject,
  startTransition,
  type SyntheticEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";

import type { ComparisonQuery } from "../../../../../model/comparison/comparison-query";
import { buildRawSpanDiffChunks } from "../../../../../model/utils/raw-span-diff";
import type { BriefChunk } from "../../../../../model/types";
import { DiffTimeoutNotice } from "../../../DiffTimeoutNotice";
import type { DiffFetchRetry } from "../../../DiffTimeoutNotice/types";
import { useDiffRetryLanding } from "../../../DiffTimeoutNotice/useDiffRetryLanding";
import { GuestDiff } from "../GuestDiff";
import { GuestDiffVariants } from "../GuestDiff/types";
import type { ChangesReviewWiring } from "../types";
import { readFoundLine, scrollToFoundLine } from "./found-line";
import { useFindKeys } from "./hooks/useFindKeys";
import styles from "./RawSpanDiff.module.scss";
import { joinClosedFileLines, listClosedFileLines } from "./utils";

export interface RawSpanDiffProps {
  range?: ReactNode;
  fallback?: boolean;
  pending?: boolean;
  /** Live span-diff descriptor for the active baseline → selected head. */
  query: ComparisonQuery<string>;
  /** What the guest tables need to take a comment; absent leaves every row inert. */
  review?: ChangesReviewWiring | undefined;
  /** The Changes Only summary, shown when the raw diff is toggled off. */
  children: ReactNode;
}

interface RawSpanDiffState {
  showRaw: boolean;
  keepRaw: () => void;
  toggle: () => void;
  isLoading: boolean;
  isError: boolean;
  /** The fetch SUCCEEDED, an empty `chunks` then means a no-change span. */
  isSuccess: boolean;
  /** GitHub did not render the span in time; the body offers a retry. */
  timeout: DiffFetchRetry | undefined;
  /** Where focus lands when the span arrives after a timed-out read. */
  filesRef: RefObject<HTMLDivElement | null>;
  /** Where it lands when the retry fails with another error. */
  unavailableRef: RefObject<HTMLParagraphElement | null>;
  /** The status line's text for that arrival. */
  announcement: string;
  chunks: BriefChunk[];
}

/**
 * Facade hook: owns the ephemeral toggle and the span-diff fetch, and
 * reshapes the diff text into one guest chunk per file. Missing prose opens
 * the raw view until the reviewer chooses a mode or the summary arrives.
 */
function useRawSpanDiff(
  query: ComparisonQuery<string>,
  fallback: boolean,
  pending: boolean,
): RawSpanDiffState {
  const [requested, setShowRaw] = useState<boolean>();
  const shouldFetch = requested ?? (fallback && !pending);
  // The toggle GATES the descriptor's own `enabled`, never overrides it: a
  // descriptor guarding an unavailable span stays unfetched even when the
  // reviewer opens the raw view.
  const guarded = query.enabled === false;
  const diff = useQuery({
    ...query,
    enabled: shouldFetch && !guarded,
  });
  const cached = !guarded && diff.data !== undefined;
  const showRaw = requested ?? (fallback && (!pending || cached));
  const filesRef = useRef<HTMLDivElement>(null);
  const unavailableRef = useRef<HTMLParagraphElement>(null);
  const landing = useDiffRetryLanding(
    diff,
    () => filesRef.current ?? unavailableRef.current,
  );
  // `enabled: false` only blocks fetching, react-query still serves a cached
  // body for the same key, so the guard has to veto the cache too.
  const body = guarded || !showRaw ? undefined : diff.data;
  const automatic = requested === undefined && fallback && Boolean(body);
  useEffect(() => {
    if (!automatic) {
      return;
    }
    function keep(event: Event) {
      const files = filesRef.current;
      if (!files || files.closest("[hidden], [inert]")) {
        return;
      }
      const { target } = event;
      const inPane =
        target instanceof Node &&
        (target.contains(files) || files.contains(target));
      if (target === event.currentTarget || inPane) {
        setShowRaw(true);
      }
    }
    window.addEventListener("scroll", keep, true);
    return () => window.removeEventListener("scroll", keep, true);
  }, [automatic]);
  const { t } = useTranslation();
  const chunks = useMemo(
    () => (body === undefined ? [] : buildRawSpanDiffChunks(t, body)),
    [body, t],
  );
  return {
    showRaw,
    keepRaw: () => setShowRaw(true),
    toggle: () => setShowRaw(!showRaw),
    isLoading: !guarded && diff.isLoading,
    isError: !guarded && diff.isError,
    isSuccess: !guarded && diff.isSuccess,
    timeout: guarded ? undefined : landing.retry,
    filesRef,
    unavailableRef,
    announcement: landing.announcement,
    chunks,
  };
}

export function RawSpanDiff({
  query,
  review,
  children,
  range,
  fallback = false,
  pending = false,
}: RawSpanDiffProps) {
  const { t } = useTranslation();
  const raw = useRawSpanDiff(query, fallback, pending);
  return (
    <div className={styles["wrap"]}>
      <div className={styles["toolbar"]}>
        {range}
        {/* Toggle-button contract: the accessible NAME stays stable across
            presses; only aria-pressed flips. */}
        <ToolbarButton
          aria-pressed={raw.showRaw}
          className={styles["toggle"]}
          onClick={raw.toggle}
        >
          {t("brief.diff.rawToggle")}
        </ToolbarButton>
      </div>
      {fallback || !raw.showRaw ? children : null}
      {raw.showRaw ? <RawSpanDiffBody review={review} state={raw} /> : null}
      <p className="sr-only" role="status">
        {raw.announcement}
      </p>
    </div>
  );
}

interface RawSpanDiffBodyProps {
  state: RawSpanDiffState;
  review: ChangesReviewWiring | undefined;
}

function RawSpanDiffBody({ state, review }: RawSpanDiffBodyProps) {
  const { t } = useTranslation();
  const [searching, setSearching] = useState(false);
  // Find needs every table, and the reader still has to type the words, so
  // they mount in slices the page can interrupt.
  const mountEveryTable = () => {
    const files = state.filesRef.current;
    if (!files || files.closest("[hidden], [inert]")) {
      return;
    }
    state.keepRaw();
    startTransition(() => setSearching(true));
  };
  useFindKeys(mountEveryTable);
  if (state.isLoading) {
    return (
      <p className={styles["meta"]} role="status">
        {t("brief.diff.rawLoading")}
      </p>
    );
  }
  // A SUCCESSFUL fetch with no per-file chunks is a legitimate no-change span,
  // not a failure; "not viewable" stays for errors and guarded descriptors.
  if (state.isSuccess && state.chunks.length === 0) {
    return (
      <p className={styles["meta"]} role="status">
        {t("brief.diff.rawIdentical")}
      </p>
    );
  }
  if (state.timeout !== undefined) {
    return <DiffTimeoutNotice retry={state.timeout} />;
  }
  if (state.isError || state.chunks.length === 0) {
    return (
      <p
        className={styles["meta"]}
        ref={state.unavailableRef}
        role="status"
        tabIndex={-1}
      >
        {t("brief.diff.rawUnavailable")}
      </p>
    );
  }
  const expand =
    state.chunks.length <= MAX_EXPANDED_FILES &&
    state.chunks.reduce(
      (total, chunk) => total + (chunk.diff?.length ?? 0),
      0,
    ) <= MAX_EXPANDED_ROWS;
  return (
    <div
      className={styles["files"]}
      ref={state.filesRef}
      tabIndex={-1}
      onWheelCapture={state.keepRaw}
      onPointerDownCapture={state.keepRaw}
      onFocusCapture={state.keepRaw}
    >
      {state.chunks.map((chunk) => (
        <SpanFile
          chunk={chunk}
          key={chunk.id}
          onFound={mountEveryTable}
          openByDefault={expand}
          review={review}
          searching={searching}
        />
      ))}
    </div>
  );
}

const MAX_EXPANDED_FILES = 5;
const MAX_EXPANDED_ROWS = 500;

interface SpanFileProps {
  chunk: BriefChunk;
  openByDefault: boolean;
  /** The reader is searching the page, so the table mounts while closed. */
  searching: boolean;
  /** The browser's find opened this panel before its table was there. */
  onFound: () => void;
  review: ChangesReviewWiring | undefined;
}

/**
 * One file's panel. The table mounts when the reader reaches for the panel or
 * searches the page. Until then the closed panel holds the file's text
 * without markup, because the browser's find opens a closed panel only when
 * the text is inside it. Collapsing keeps the table mounted, so a composer it
 * hosts is dismissed here rather than left open out of sight.
 */
function SpanFile({
  chunk,
  openByDefault,
  searching,
  onFound,
  review,
}: SpanFileProps) {
  const { dismissComposer } = useReviewActions();
  const hostsComposer = useReviewFlow(
    (state) => getComposerHost(state.composer) === chunk.id,
  );
  const [reached, setReached] = useState(openByDefault);
  const [found, setFound] = useState(false);
  const showsTable = reached || searching;
  const displayFile = formatDisplayPath(chunk.file);
  const closedTextRef = useRef<HTMLPreElement>(null);
  const threads = review?.lineThreadsByFile?.get(chunk.file);
  const closedText = showsTable
    ? undefined
    : joinClosedFileLines(listClosedFileLines(chunk, threads));
  // The pointer or focus comes before the press, so the press only opens.
  const handleApproach = () => startTransition(() => setReached(true));
  // The press comes before the panel opens, so its first frame has the table.
  const handlePress = () => setReached(true);
  // Find has already scrolled to its match in the text, and the table that
  // takes over wraps its lines differently.
  const mountFoundTable = (panel: HTMLDetailsElement) => {
    const lines = listClosedFileLines(chunk, threads);
    const line = readFoundLine(closedTextRef.current, lines);
    flushSync(() => {
      setFound(true);
      setReached(true);
    });
    scrollToFoundLine(panel, line);
    onFound();
  };
  const handleToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const panel = event.currentTarget;
    if (panel.open) {
      if (!showsTable) {
        mountFoundTable(panel);
      }
    } else if (hostsComposer) {
      dismissComposer();
    }
  };

  return (
    <details
      className={styles["file"]}
      data-state={found ? "found" : undefined}
      onToggle={handleToggle}
      open={openByDefault}
    >
      <summary
        className={styles["fileName"]}
        onClick={handlePress}
        onFocus={handleApproach}
        onPointerEnter={handleApproach}
      >
        {displayFile}
      </summary>
      {showsTable ? (
        <GuestDiff
          chunk={chunk}
          review={review}
          variant={GuestDiffVariants.FILE}
        />
      ) : (
        <pre className={styles["closedText"]} ref={closedTextRef}>
          {closedText}
        </pre>
      )}
    </details>
  );
}
