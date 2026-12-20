import type { CombinedResult } from "contract";
import { useId } from "react";
import { Button, ButtonVariants } from "@web/components/Button";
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
    message,
    selected,
    controls,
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
      {selected?.current ? (
        <RelatedCodePanel
          key={`related-${selected.id}`}
          scope={props.scope}
          result={selected}
        />
      ) : null}
      {controls ? (
        <section
          className={styles["controls"]}
          aria-label={t("combined.request.title")}
        >
          <div>
            <h2>{t("combined.request.title")}</h2>
            <div id={description} role="status">
              {message}
              {paused ? <p>{t("combined.status.paused")}</p> : null}
              {quoted ? (
                <>
                  <p>{request.recipient}</p>
                  <p>
                    {request.usage} {request.price}
                  </p>
                  {request.limitation ? <p>{request.limitation}</p> : null}
                  <p>{t("combined.request.risk")}</p>
                </>
              ) : null}
            </div>
          </div>
          {request.canCheck ? (
            <Button disabled={request.blocked} onClick={request.check}>
              {request.checkLabel}
            </Button>
          ) : null}
          {action ? (
            <Button
              aria-describedby={description}
              disabled={action.disabled}
              onClick={action.activate}
            >
              {action.label}
            </Button>
          ) : null}
        </section>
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
    </>
  );
}
