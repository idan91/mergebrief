import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { RevisionPresentation } from "../../../../../model/comparison/revision-explanation";
import styles from "./RevisionSummary.module.scss";

export interface RevisionSummaryProps {
  view: RevisionPresentation;
  headingId: string;
  children: ReactNode;
}

export function RevisionSummary({
  view,
  headingId,
  children,
}: RevisionSummaryProps) {
  const { t } = useTranslation();
  const { baseline, head, effects } = view;
  const count = effects.length;
  const multiple = count > 1;
  const hasRange = baseline !== undefined && head !== undefined;
  const rangeKey =
    typeof baseline === "string"
      ? "brief.changes.commitRange"
      : "brief.changes.briefRange";

  return (
    <>
      <summary className={styles["summary"]} data-revision-heading="">
        <h2 id={headingId}>
          {t(view.title)}
          {multiple ? <span className={styles["count"]}>{count}</span> : null}
          {hasRange ? (
            <span className={styles["range"]}>
              {t(rangeKey, { from: baseline, to: head })}
            </span>
          ) : null}
        </h2>
      </summary>
      {multiple ? (
        <div className={styles["controls"]}>
          <span>{t("brief.toolbar.changes", { count })}</span>
          {children}
        </div>
      ) : null}
    </>
  );
}
