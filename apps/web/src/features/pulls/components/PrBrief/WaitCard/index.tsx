// The wait surface for the DB-brief route: the status first, the diff under
// it. The body's polite live region announces the heading; the progress line
// is its own polite region, so a part landing is read in place and the
// heading never re-announces.
import type { GenerationPartsView, WaitReason } from "contract";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { DiffView } from "@web/components/DiffRows/types";
import { deriveGenerationWait } from "@web/utils/generation-wait";
import { GenerationWaits } from "@web/utils/generation-wait/types";
import type { Span } from "../../../utils/briefRouteState";
import type { RerunNoteInput } from "../failed-head";
import { waitLabel } from "../waiting-head";
import { DiffList } from "./DiffList";
import { FileRail } from "./FileRail";
import { FilesReadStates } from "./files-reading/types";
import { useFilesReading } from "./files-reading/useFilesReading";
import { holdsFileRail } from "./files-reading/utils";
import { PlannedGroups } from "./PlannedGroups";
import { StatusHead } from "./StatusHead";
import { TrackBar } from "./TrackBar";
import { selectWaitDetail } from "./utils";
import styles from "./WaitCard.module.scss";

export interface WaitCardProps {
  status: "pending" | "running";
  phase: string | undefined;
  /** The brief opens once its high-level explanation is written. */
  explainsEveryBrief?: boolean | undefined;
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
  /** The `diff` URL param: a deep link to one diff view. */
  diffSearch?: DiffView | undefined;
  /** Drops `diff` from the URL once the reader chooses a view. */
  clearDiffParam?: (() => void) | undefined;
}

export function WaitCard({
  status,
  phase,
  explainsEveryBrief,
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
  diffSearch,
  clearDiffParam,
}: WaitCardProps) {
  const { t } = useTranslation();
  const barRef = useRef<HTMLDivElement>(null);
  const reading = useFilesReading({
    repoId,
    prNumber,
    span,
    barRef,
    diffSearch,
    clearDiffParam,
  });
  const railed = holdsFileRail(reading.state);
  const heading = waitLabel(t, { status, phase, waitReason, pendingNotice });
  const stalled =
    deriveGenerationWait({ status, waitReason }) === GenerationWaits.STALLED;
  const detail = selectWaitDetail(t, { span, stalled, rerun });
  const isPlanned = status === "running" && parts !== undefined;
  const prRef =
    repoSlug === undefined
      ? undefined
      : t("pulls.wait.prRef", { repo: repoSlug, number: prNumber });

  return (
    <div className={styles["shell"]} data-variant={railed ? "rail" : "page"}>
      {railed ? (
        <div className={styles["rail"]}>
          <FileRail reading={reading} />
        </div>
      ) : null}
      <main
        className={styles["page"]}
        data-state={stalled ? "stalled" : "tracking"}
        id="main-content"
        tabIndex={-1}
      >
        <StatusHead
          busy={!stalled}
          heading={heading}
          prRef={prRef}
          prTitle={prTitle}
        />
        {/* A stalled wait shows no track: a track would promise progress. */}
        {stalled ? null : (
          <TrackBar
            barRef={barRef}
            explainsEveryBrief={explainsEveryBrief}
            heading={heading}
            prRef={prRef}
            prTitle={prTitle}
            parts={parts}
            phase={phase}
            startedAt={startedAt}
            status={status}
          >
            {span === undefined ? null : (
              <PlannedGroups
                head={span.head}
                isPlanned={isPlanned}
                prNumber={prNumber}
                repoId={repoId}
                startedAt={startedAt}
              />
            )}
          </TrackBar>
        )}
        {detail === undefined ? null : (
          <p className={styles["detail"]}>{detail}</p>
        )}
        {reading.state === FilesReadStates.IDLE ? null : (
          <div className={styles["diff"]} ref={reading.listWidthRef}>
            <DiffList reading={reading} />
          </div>
        )}
      </main>
    </div>
  );
}
