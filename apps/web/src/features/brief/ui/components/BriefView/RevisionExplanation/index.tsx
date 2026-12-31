import { useMobileViewport } from "@web/hooks/useMobileViewport";
import type { EvidenceReview } from "./SupportingCode/utils";
import { SupportingCode } from "./SupportingCode";
import type { ComparisonQuery } from "../../../../model/comparison/comparison-query";
import { useTranslation } from "react-i18next";
import { Markdown } from "@web/components/Markdown";
import {
  projectRevision,
  type RevisionSource,
} from "../../../../model/comparison/revision-explanation";
import type { CompareParam } from "../../../../model/comparison/types";
import { DeltaContext } from "../DeltaContext";
import styles from "./RevisionExplanation.module.scss";

export interface RevisionExplanationProps {
  review?: EvidenceReview | undefined;
  compare: CompareParam;
  source: RevisionSource;
  collapsed?: boolean;
  query?: ComparisonQuery<string> | undefined;
}

export function RevisionExplanation({
  compare,
  review,
  source,
  collapsed,
  query,
}: RevisionExplanationProps) {
  const { t } = useTranslation();
  const mobile = useMobileViewport();
  const view = projectRevision(compare, source);
  if (!view) {
    return null;
  }
  const hasArtifact = view.delta || view.narrative;
  const showMessage = collapsed || hasArtifact;
  const rangeKey =
    typeof view.baseline === "string"
      ? "brief.changes.commitRange"
      : "brief.changes.briefRange";
  const title = (
    <>
      {t(view.title)}
      {view.baseline !== undefined && view.head !== undefined ? (
        <span className={styles["range"]}>
          {t(rangeKey, {
            from: view.baseline,
            to: view.head,
          })}
        </span>
      ) : null}
    </>
  );
  const body = (
    <div className={styles["body"]}>
      {showMessage && view.message ? (
        <p role="status">{t(view.message)}</p>
      ) : null}
      {view.delta && !view.effects.length ? (
        <Markdown content={view.lead} />
      ) : (
        <p className={styles["lead"]}>{view.lead}</p>
      )}
      {view.effects.map((effect, index) => (
        <div key={index} className={styles["effect"]}>
          {effect.text ? <p>{effect.text}</p> : null}
          {mobile
            ? effect.rows?.map((row, position) => (
                <dl key={position} className={styles["stacked"]}>
                  <dt>{t("brief.changes.condition")}</dt>
                  <dd>{row.condition}</dd>
                  <dt>{t("brief.changes.before")}</dt>
                  <dd>{row.before}</dd>
                  <dt>{t("brief.changes.after")}</dt>
                  <dd>{row.after}</dd>
                </dl>
              ))
            : null}
          {!mobile && effect.rows?.length ? (
            <table className={styles["values"]}>
              <thead>
                <tr>
                  <th scope="col">{t("brief.changes.condition")}</th>
                  <th scope="col">{t("brief.changes.before")}</th>
                  <th scope="col">{t("brief.changes.after")}</th>
                </tr>
              </thead>
              <tbody>
                {effect.rows.map((row, position) => (
                  <tr key={position}>
                    <th scope="row">{row.condition}</th>
                    <td>{row.before}</td>
                    <td>{row.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          <SupportingCode
            review={review}
            query={query}
            view={view}
            effect={effect}
          />
        </div>
      ))}
      {view.delta ? <DeltaContext brief={view.delta} /> : null}
    </div>
  );
  if (collapsed) {
    return (
      <details className={styles["disclosure"]}>
        <summary data-revision-heading="">{title}</summary>
        {body}
      </details>
    );
  }
  if (!hasArtifact && !view.baseline) {
    return null;
  }
  return (
    <section className={styles["account"]}>
      <h2 tabIndex={-1} data-revision-heading="">
        {title}
      </h2>
      {body}
    </section>
  );
}
