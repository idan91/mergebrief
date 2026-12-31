import { useTranslation } from "react-i18next";
import { Markdown } from "@web/components/Markdown";
import type { ComparisonQuery } from "../../../../model/comparison/comparison-query";
import type { RevisionPresentation } from "../../../../model/comparison/revision-explanation";
import { DeltaContext } from "../DeltaContext";
import type { EvidenceReview } from "./SupportingCode/utils";
import { RevisionPoint } from "./RevisionPoint";
import styles from "./RevisionExplanation.module.scss";

export interface RevisionExplanationProps {
  view: RevisionPresentation | undefined;
  review?: EvidenceReview | undefined;
  collapsed?: boolean;
  query?: ComparisonQuery<string> | undefined;
}

export function RevisionExplanation({
  view,
  review,
  collapsed,
  query,
}: RevisionExplanationProps) {
  const { t } = useTranslation();
  if (!view || (!collapsed && !view.delta && !view.narrative)) {
    return null;
  }
  const { baseline, head } = view;
  const hasRange = baseline !== undefined && head !== undefined;
  const rangeKey =
    typeof baseline === "string"
      ? "brief.changes.commitRange"
      : "brief.changes.briefRange";
  const [first, ...others] = view.effects;
  const lead =
    view.delta && !first ? (
      <Markdown content={view.lead} />
    ) : (
      <RevisionPoint view={view} effect={first} review={review} query={query} />
    );
  const body = (
    <div className={styles["body"]}>
      {view.message ? <p role="status">{t(view.message)}</p> : null}
      {!view.message || first ? lead : null}
      {others.map((effect, index) => (
        <RevisionPoint
          key={index}
          view={view}
          effect={effect}
          review={review}
          query={query}
        />
      ))}
      {view.delta ? <DeltaContext brief={view.delta} /> : null}
    </div>
  );

  if (collapsed) {
    return (
      <details className={styles["disclosure"]}>
        <summary data-revision-heading="">
          {t(view.title)}
          {hasRange ? (
            <span className={styles["range"]}>
              {t(rangeKey, { from: baseline, to: head })}
            </span>
          ) : null}
        </summary>
        {body}
      </details>
    );
  }
  return (
    <section
      className={styles["account"]}
      tabIndex={-1}
      data-revision-heading=""
    >
      {!hasRange ? <p className={styles["label"]}>{t(view.title)}</p> : null}
      {body}
    </section>
  );
}
