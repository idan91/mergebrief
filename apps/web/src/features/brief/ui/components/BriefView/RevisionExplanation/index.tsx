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
  compare: CompareParam;
  source: RevisionSource;
  collapsed?: boolean;
  query?: ComparisonQuery<string> | undefined;
}

export function RevisionExplanation({
  compare,
  source,
  collapsed,
  query,
}: RevisionExplanationProps) {
  const { t } = useTranslation();
  const view = projectRevision(compare, source);
  if (!view || (!collapsed && view.message)) {
    return null;
  }
  const title = (
    <>
      {t(view.title)}
      {view.baseline !== undefined && view.head !== undefined ? (
        <span className={styles["range"]}>
          {t("brief.changes.briefRange", {
            from: view.baseline,
            to: view.head,
          })}
        </span>
      ) : null}
    </>
  );
  const body = (
    <div className={styles["body"]}>
      {view.message ? <p role="status">{t(view.message)}</p> : null}
      {view.delta && !view.effects.length ? (
        <Markdown content={view.lead} />
      ) : (
        <p className={styles["lead"]}>{view.lead}</p>
      )}
      {view.effects.map((effect, index) => (
        <div key={index} className={styles["effect"]}>
          {effect.text ? <p>{effect.text}</p> : null}
          {effect.rows?.length ? (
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
          {query ? (
            <SupportingCode query={query} view={view} effect={effect} />
          ) : null}
        </div>
      ))}
      {view.delta ? <DeltaContext brief={view.delta} /> : null}
    </div>
  );
  if (collapsed) {
    return (
      <details className={styles["disclosure"]}>
        <summary>{title}</summary>
        {body}
      </details>
    );
  }
  return (
    <section className={styles["account"]}>
      <h2>{title}</h2>
      {body}
    </section>
  );
}
