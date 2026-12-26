import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames } from "@web/components/Icon/types";
import { CappedNote } from "../CappedNote";
import { PanelSkeleton } from "../PanelSkeleton";
import { SpendFailure } from "../SpendFailure";
import { SpendRefused } from "../SpendRefused";
import { SpendCount } from "../SpendCount";
import { SpendMeter } from "../SpendMeter";
import { SpendSentence } from "../SpendSentence";
import { SPEND_HEADING_ID } from "../consts";
import { useHandedOffFocus } from "../hooks/useHandedOffFocus";
import { SpendLevels } from "../types";
import { useSpendSectionFacade } from "./useSpendSectionFacade";
import styles from "./SpendSection.module.scss";

export interface SpendSectionProps {
  /** The Overview sub-tab shows: the count polls only then. */
  active: boolean;
}

export function SpendSection({ active }: SpendSectionProps) {
  const { t } = useTranslation();
  const {
    view,
    reading,
    failed,
    refused,
    stale,
    retry,
    focusHandedOff,
    handOffFocus,
    clearFocusHandOff,
  } = useSpendSectionFacade(active);
  const headingRef = useHandedOffFocus(focusHandedOff, clearFocusHandOff);

  if (refused) {
    return (
      <SpendRefused
        focusHandedOff={focusHandedOff}
        onFocusTaken={clearFocusHandOff}
      />
    );
  }
  if (failed) {
    return <SpendFailure onFocusHandOff={handOffFocus} onRetry={retry} />;
  }
  const loading = view === undefined || reading === undefined;
  if (loading) {
    return <PanelSkeleton />;
  }

  const capped = reading.level === SpendLevels.CAPPED;

  return (
    <section aria-labelledby={SPEND_HEADING_ID} className={styles["root"]}>
      <h2
        ref={headingRef}
        className={styles["heading"]}
        id={SPEND_HEADING_ID}
        tabIndex={-1}
      >
        <Icon name={IconNames.CLOCK} />
        {t("spend.heading")}
      </h2>
      <div className={styles["count"]}>
        <SpendCount cap={view.cap} startedRuns={view.startedRuns} />
        {view.cap === undefined ? undefined : (
          <SpendMeter
            cap={view.cap}
            level={reading.level}
            startedRuns={view.startedRuns}
          />
        )}
        <SpendSentence reading={reading} view={view} />
        <p className={styles["detail"]}>{t("spend.explanations")}</p>
        {stale ? (
          <p className={styles["detail"]}>
            {t("spend.stale", { time: reading.readAtLocal })}
          </p>
        ) : undefined}
        {capped ? <CappedNote /> : undefined}
      </div>
    </section>
  );
}
