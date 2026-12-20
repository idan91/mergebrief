import { useTranslation } from "react-i18next";
import { Button, ButtonVariants } from "@web/components/Button";
import type { CombinedView } from "../../types";
import type { CombinedPanelProps } from "..";
import { useCombinedSelection } from "./useCombinedSelection";
import styles from "./CombinedReader.module.scss";

export interface CombinedReaderProps extends CombinedPanelProps {
  view: CombinedView;
}
export function CombinedReader(props: CombinedReaderProps) {
  const {
    selected,
    accessLost,
    expanded,
    toggle,
    currentAvailable,
    historyAvailable,
    entries,
    select,
    historical,
    empty,
    unavailable,
  } = useCombinedSelection(props);
  const { t } = useTranslation();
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
