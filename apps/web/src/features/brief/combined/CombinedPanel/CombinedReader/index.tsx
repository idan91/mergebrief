import type { CombinedResult } from "contract";
import { useId } from "react";
import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import MergeBriefMark from "@web/components/icons/mergebrief-mark.svg?react";
import { MarkLoader } from "@web/components/MarkLoader";
import {
  MarkLoaderSizes,
  MarkLoaderTones,
} from "@web/components/MarkLoader/types";
import type { CombinedView } from "../../types";
import type { CombinedPanelProps } from "..";
import { RelatedCodePanel } from "../../RelatedCode";
import { useCombinedReaderFacade } from "./useCombinedReaderFacade";
import styles from "./CombinedReader.module.scss";

export interface CombinedReaderProps extends CombinedPanelProps {
  refreshing: boolean;
  view: CombinedView;
  open: () => Promise<CombinedResult | undefined>;
}
export function CombinedReader(props: CombinedReaderProps) {
  const {
    t,
    action,
    heading,
    showEstimate,
    message,
    selected,
    controls,
    working,
    intro,
    accessLost,
    paused,
    quoted,
    request,
    expanded,
    toggle,
    currentAvailable,
    historyAvailable,
    entries,
    select,
    historical,
    empty,
    unavailable,
  } = useCombinedReaderFacade(props);
  const description = useId();
  const compact = selected?.current && !message && !quoted && !working;
  const secondary = quoted || working || compact;
  const variant = secondary ? ButtonVariants.GHOST : ButtonVariants.SECONDARY;

  if (accessLost) {
    return <p role="status">{t("combined.reason.denied")}</p>;
  }
  return (
    <>
      {historical ? <p role="status">{historical}</p> : null}
      {unavailable ? (
        <p role="status">{t("combined.history.missing")}</p>
      ) : null}
      {selected ? props.renderResult(selected) : null}
      <div className={styles["tools"]}>
        {selected?.current ? (
          <RelatedCodePanel
            key={`related-${selected.id}`}
            scope={props.scope}
            result={selected}
          />
        ) : null}
        {historyAvailable ? (
          <div className={styles["history"]}>
            {currentAvailable ? (
              <Button onClick={currentAvailable}>
                {t("combined.history.current")}
              </Button>
            ) : null}
            <Button
              variant={ButtonVariants.GHOST}
              aria-expanded={expanded}
              onClick={toggle}
            >
              {t("combined.history.saved")}
            </Button>
            {expanded ? (
              <>
                {empty ? (
                  <p role="status">{t("combined.history.empty")}</p>
                ) : null}
                {entries.map((entry) => (
                  <Button
                    key={entry.id}
                    aria-pressed={entry.pressed}
                    onClick={() => select(entry.id)}
                  >
                    {entry.label}
                  </Button>
                ))}
              </>
            ) : null}
          </div>
        ) : null}
        {controls ? (
          <section
            className={styles["controls"]}
            data-failed={request.failed || undefined}
            data-compact={compact || undefined}
            aria-label={t("combined.request.title")}
          >
            <div className={styles["summary"]}>
              {working ? (
                <MarkLoader
                  tone={MarkLoaderTones.BRAND}
                  size={MarkLoaderSizes.LG}
                  testId="explanation-progress"
                />
              ) : null}
              {request.failed ? (
                <MergeBriefMark
                  className={styles["mark"]}
                  aria-hidden="true"
                  focusable="false"
                  data-testid="explanation-failure"
                />
              ) : null}
              <div className={styles["copy"]}>
                <h2 ref={heading} tabIndex={-1}>
                  {t("combined.request.title")}
                </h2>
                <div
                  id={description}
                  role="status"
                  className={styles["details"]}
                >
                  {request.failed ? (
                    <p>
                      {message} {t("combined.status.continue")}
                    </p>
                  ) : (
                    message
                  )}
                  {paused ? <p>{t("combined.status.paused")}</p> : null}
                  {!message && !quoted ? <p>{intro}</p> : null}
                  {quoted ? (
                    <>
                      <p>{request.recipient}</p>
                      <div className={styles["estimate"]}>
                        <span>{request.usage}</span>
                        <span>{request.price}</span>
                      </div>
                      {request.limitation ? <p>{request.limitation}</p> : null}
                      <p>{t("combined.request.risk")}</p>
                    </>
                  ) : null}
                </div>
              </div>
            </div>
            <div className={styles["actions"]}>
              {showEstimate ? (
                <Button
                  size={ButtonSizes.SM}
                  variant={variant}
                  disabled={request.blocked}
                  onClick={request.check}
                >
                  {request.checkLabel}
                </Button>
              ) : null}
              {action ? (
                <Button
                  variant={
                    working ? ButtonVariants.GHOST : ButtonVariants.SECONDARY
                  }
                  size={ButtonSizes.SM}
                  aria-describedby={description}
                  disabled={action.disabled}
                  onClick={action.activate}
                >
                  {action.label}
                </Button>
              ) : null}
            </div>
          </section>
        ) : null}
      </div>
    </>
  );
}
