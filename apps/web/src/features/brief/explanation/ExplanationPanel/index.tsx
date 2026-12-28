import type { ExplanationResult } from "contract";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ExplanationScope } from "../types";
import { useExplanation } from "../useExplanation";
import { isExplained } from "../utils";
import { RunCard } from "./RunCard";
import { TurnedOffNotice } from "./TurnedOffNotice";
import { useExplanationPanelFacade } from "./useExplanationPanelFacade";
import styles from "./ExplanationPanel.module.scss";

export interface ExplanationPanelProps {
  scope: ExplanationScope;
  readOnly?: boolean;
  announce: (message: string) => void;
  renderResult: (result: ExplanationResult) => ReactNode;
}

/** The pull request's explanation, or the one control that asks for it. */
export function ExplanationPanel(props: ExplanationPanelProps) {
  const { t } = useTranslation();
  const {
    region,
    off,
    offForInstance,
    result,
    arrived,
    outdated,
    showOutdatedNote,
    showCard,
    run,
    ask,
  } = useExplanationPanelFacade(props);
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
      aria-label={t("explanation.request.title")}
      data-explained={explained || undefined}
    >
      {showCard ? <RunCard run={run} outdated={outdated} onAsk={ask} /> : null}
      {showOutdatedNote ? (
        <p className={styles["outdated"]}>
          {t("explanation.request.outdated")}
        </p>
      ) : null}
      {result ? (
        <div className={arrived ? "reveal" : undefined}>
          {props.renderResult(result)}
        </div>
      ) : null}
    </section>
  );
}
