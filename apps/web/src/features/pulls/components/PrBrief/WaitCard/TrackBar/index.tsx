import type { ReactNode, RefObject } from "react";
import { useTranslation } from "react-i18next";

import { MarkLoader } from "@web/components/MarkLoader";
import { MarkLoaderTones } from "@web/components/MarkLoader/types";
import { useHydrated } from "@web/hooks/useHydrated";
import { useStuckAttributes } from "@web/hooks/useStuckAttributes";
import { renderedLocale } from "@web/i18n/locale";
import { PhaseTrack } from "../PhaseTrack";
import type { PhaseTrackInput } from "../PhaseTrack/types";
import { selectWaitProgress } from "../utils";
import styles from "./TrackBar.module.scss";

export interface TrackBarProps extends PhaseTrackInput {
  /** The wait's status line, copied small into the pinned bar. */
  heading: string;
  prTitle: string | undefined;
  /** The repository and number, already worded. */
  prRef: string | undefined;
  /** When the running attempt started, ISO 8601. */
  startedAt: string | undefined;
  /** The bar itself, for the page that scrolls its files under it. */
  barRef: RefObject<HTMLDivElement | null>;
  /** What the progress line offers beside its text, outside its live region. */
  children?: ReactNode;
}

/**
 * The phase track in the bar that pins to the top of the page, with the
 * progress line under it. Once pinned, the bar shows small copies of the
 * status head and the parts count for the eye; the head and the line are the
 * ones read aloud.
 */
export function TrackBar({
  heading,
  prTitle,
  prRef,
  status,
  phase,
  parts,
  explainsEveryBrief,
  startedAt,
  barRef,
  children,
}: TrackBarProps) {
  const { t, i18n } = useTranslation();
  const hydrated = useHydrated();
  useStuckAttributes(barRef);
  const progress = selectWaitProgress(t, {
    status,
    parts,
    startedAt: hydrated ? startedAt : undefined,
    locale: renderedLocale(i18n.resolvedLanguage),
  });

  return (
    <>
      <div className={styles["bar"]} data-testid="wait-track-bar" ref={barRef}>
        <div aria-hidden="true" className={styles["pinnedHead"]}>
          <div className={styles["pinnedHeadRow"]}>
            <MarkLoader tone={MarkLoaderTones.BRAND} />
            <span className={styles["pinnedStatus"]}>{heading}</span>
            {prTitle === undefined ? null : (
              <span className={styles["pinnedTitle"]}>{prTitle}</span>
            )}
            {prRef === undefined ? null : (
              <span className={styles["pinnedRef"]}>{prRef}</span>
            )}
          </div>
        </div>
        <div className={styles["track"]}>
          <PhaseTrack
            explainsEveryBrief={explainsEveryBrief}
            parts={parts}
            phase={phase}
            status={status}
          />
        </div>
        {progress.parts === undefined ? null : (
          <span aria-hidden="true" className={styles["pinnedParts"]}>
            {progress.parts}
          </span>
        )}
      </div>
      <div className={styles["line"]}>
        <p
          aria-atomic="true"
          aria-live="polite"
          className={styles["note"]}
          data-testid="wait-progress"
        >
          {progress.parts === undefined ? null : <span>{progress.parts}</span>}{" "}
          {progress.started === undefined ? null : (
            <span className="sr-only">{progress.started}</span>
          )}
        </p>
        {children}
        {progress.started === undefined ? null : (
          <span aria-hidden="true" className={styles["started"]}>
            {progress.started}
          </span>
        )}
      </div>
    </>
  );
}
