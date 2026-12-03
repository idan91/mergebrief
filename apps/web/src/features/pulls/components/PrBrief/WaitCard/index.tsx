// The wait surface for the DB-brief route: the status first, the diff under
// it. The body's polite live region announces the heading; the progress line
// is its own polite region, so a part landing is read in place and the
// heading never re-announces.
import type { GenerationPartsView, WaitReason } from "contract";
import { useTranslation } from "react-i18next";
import { renderedLocale } from "@web/i18n/locale";
import { deriveGenerationWait } from "@web/utils/generation-wait";
import { GenerationWaits } from "@web/utils/generation-wait/types";
import type { Span } from "../../../utils/briefRouteState";
import type { RerunNoteInput } from "../failed-head";
import { waitLabel } from "../waiting-head";
import { LiveDiffPreview } from "./LiveDiffPreview";
import { PhaseTrack } from "./PhaseTrack";
import { StatusHead } from "./StatusHead";
import { useHydrated } from "./useHydrated";
import { usePinned } from "./usePinned";
import { selectWaitDetail, selectWaitProgress } from "./utils";
import styles from "./WaitCard.module.scss";

export interface WaitCardProps {
  status: "pending" | "running";
  phase: string | undefined;
  /** Known span → the diff under the status; unknown (first brief) → the status alone. */
  span: Span | undefined;
  repoId: string;
  prNumber: number;
  /** The PR's title, when its meta carries one. */
  prTitle?: string | undefined;
  /** `owner/name`, when its meta carries one. */
  repoSlug?: string | undefined;
  /**
   * Draft-damping notice (own-draft only): replaces the pending heading, whose
   * "shortly" is wrong while the configured window runs.
   */
  pendingNotice?: string | undefined;
  /** Why a pending generation has not started; absent shows the generic line. */
  waitReason?: WaitReason | undefined;
  /** A running multi-call run's finished parts, once its parts are planned. */
  parts?: GenerationPartsView | undefined;
  /** When the running attempt started, ISO 8601. */
  startedAt?: string | undefined;
  /** The row and PR facts that name how a stalled head runs again. */
  rerun: RerunNoteInput;
}

export function WaitCard({
  status,
  phase,
  span,
  repoId,
  prNumber,
  prTitle,
  repoSlug,
  pendingNotice,
  waitReason,
  parts,
  startedAt,
  rerun,
}: WaitCardProps) {
  const { t, i18n } = useTranslation();
  const hydrated = useHydrated();
  const { sentinelRef, pinned } = usePinned();
  const heading = waitLabel(t, { status, phase, waitReason, pendingNotice });
  const stalled =
    deriveGenerationWait({ status, waitReason }) === GenerationWaits.STALLED;
  const detail = selectWaitDetail(t, { span, stalled, rerun });
  const progress = selectWaitProgress(t, {
    status,
    parts,
    startedAt: hydrated ? startedAt : undefined,
    locale: renderedLocale(i18n.resolvedLanguage),
  });
  const prRef =
    repoSlug === undefined
      ? undefined
      : t("pulls.wait.prRef", { repo: repoSlug, number: prNumber });
  const showsPinnedParts = pinned && progress.parts !== undefined;

  return (
    <main className={styles["page"]} id="main-content" tabIndex={-1}>
      <StatusHead
        busy={!stalled}
        heading={heading}
        prRef={prRef}
        prTitle={prTitle}
      />
      {/* A stalled wait shows no track: a track would promise progress. */}
      {stalled ? null : (
        <>
          <div className={styles["sentinel"]} ref={sentinelRef} />
          <div
            className={styles["bar"]}
            data-state={pinned ? "pinned" : "resting"}
            data-testid="wait-track-bar"
          >
            <div className={styles["track"]}>
              <PhaseTrack parts={parts} phase={phase} status={status} />
            </div>
            {/* A copy for the eye once the line below has scrolled away; the line below is the one read aloud. */}
            {showsPinnedParts ? (
              <span aria-hidden="true" className={styles["pinnedParts"]}>
                {progress.parts}
              </span>
            ) : null}
          </div>
          <p
            aria-atomic="true"
            aria-live="polite"
            className={styles["note"]}
            data-testid="wait-progress"
          >
            {progress.parts === undefined ? null : (
              <span>{progress.parts}</span>
            )}{" "}
            {progress.started === undefined ? null : (
              <span className={styles["started"]}>{progress.started}</span>
            )}
          </p>
        </>
      )}
      {detail === undefined ? null : (
        <p className={styles["detail"]}>{detail}</p>
      )}
      {span === undefined ? null : (
        <div className={styles["diff"]}>
          <LiveDiffPreview prNumber={prNumber} repoId={repoId} span={span} />
        </div>
      )}
    </main>
  );
}
