import type { RefObject } from "react";
import { useTranslation } from "react-i18next";

import { useStuckAttributes } from "@web/hooks/useStuckAttributes";
import { renderedLocale } from "@web/i18n/locale";
import { PhaseTrack } from "../PhaseTrack";
import type { PhaseTrackInput } from "../PhaseTrack/types";
import { useHydrated } from "./useHydrated";
import { selectWaitProgress } from "../utils";
import styles from "./TrackBar.module.scss";

export interface TrackBarProps extends PhaseTrackInput {
  /** When the running attempt started, ISO 8601. */
  startedAt: string | undefined;
  /** The bar itself, for the page that scrolls its files under it. */
  barRef: RefObject<HTMLDivElement | null>;
}

/**
 * The phase track in the bar that pins to the top of the page, with the
 * progress line under it. Once the line has scrolled away the bar shows its
 * copy of the parts count for the eye; the line is the one read aloud.
 */
export function TrackBar({
  status,
  phase,
  parts,
  startedAt,
  barRef,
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
        <div className={styles["track"]}>
          <PhaseTrack parts={parts} phase={phase} status={status} />
        </div>
        {progress.parts === undefined ? null : (
          <span aria-hidden="true" className={styles["pinnedParts"]}>
            {progress.parts}
          </span>
        )}
      </div>
      <p
        aria-atomic="true"
        aria-live="polite"
        className={styles["note"]}
        data-testid="wait-progress"
      >
        {progress.parts === undefined ? null : <span>{progress.parts}</span>}{" "}
        {progress.started === undefined ? null : (
          <span className={styles["started"]}>{progress.started}</span>
        )}
      </p>
    </>
  );
}
