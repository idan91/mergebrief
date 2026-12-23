import type { CombinedResult } from "contract";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CombinedScope } from "../types";
import { useExplanation } from "../useExplanation";
import { isExplained } from "../utils";
import { RunCard } from "./RunCard";
import { TurnedOffNotice } from "./TurnedOffNotice";
import { useCombinedPanelFacade } from "./useCombinedPanelFacade";
import styles from "./CombinedPanel.module.scss";

export interface CombinedPanelProps {
  scope: CombinedScope;
  readOnly?: boolean;
  announce: (message: string) => void;
  renderResult: (result: CombinedResult) => ReactNode;
}

/** The pull request's explanation, or the one control that asks for it. */
export function CombinedPanel(props: CombinedPanelProps) {
  const { t } = useTranslation();
  const {
    region,
    off,
    offForInstance,
    result,
    arrived,
    outdated,
    showCard,
    run,
    ask,
  } = useCombinedPanelFacade(props);
  const explained = isExplained(useExplanation(props.scope));
  if (off) {
    return offForInstance ? <TurnedOffNotice /> : null;
  }
  const empty = !result && !showCard;
  if (empty) {
    return null;
  }

  return (
    <section
      ref={region}
      tabIndex={-1}
      className={styles["panel"]}
      aria-label={t("combined.request.title")}
      data-explained={explained || undefined}
    >
      {showCard ? <RunCard run={run} outdated={outdated} onAsk={ask} /> : null}
      {outdated && !showCard ? (
        <p className={styles["outdated"]}>{t("combined.request.outdated")}</p>
      ) : null}
      {result ? (
        <div className={arrived ? "reveal" : undefined}>
          {props.renderResult(result)}
        </div>
      ) : null}
    </section>
  );
}
