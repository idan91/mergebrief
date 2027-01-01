import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { RevisionEffect } from "brief-core/types";
import { ExplanationVisualKinds, type TableVisual } from "types/explanation";
import { InlineCodeText } from "@web/components/InlineCodeText";
import type { ComparisonQuery } from "../../../../../model/comparison/comparison-query";
import type { RevisionPresentation } from "../../../../../model/comparison/revision-explanation";
import { VisualTable } from "../../../VisualTable";
import { useMobileViewport } from "@web/hooks/useMobileViewport";
import type { EvidenceReview } from "../SupportingCode/utils";
import { SupportingCode } from "../SupportingCode";
import { splitRevisionPoint } from "./utils";
import styles from "./RevisionPoint.module.scss";

export interface RevisionPointProps {
  review?: EvidenceReview | undefined;
  view: RevisionPresentation;
  effect: RevisionEffect | undefined;
  nested: boolean;
  expanded: boolean;
  onToggle: () => void;
  query?: ComparisonQuery<string> | undefined;
}

export function RevisionPoint({
  view,
  effect,
  nested,
  expanded,
  onToggle,
  query,
  review,
}: RevisionPointProps) {
  const { t } = useTranslation();
  const mobile = useMobileViewport();
  const headingId = useId();
  const multiple = view.effects.length > 1;
  const Heading = nested ? "h3" : "h2";
  const { headline, detail } = splitRevisionPoint(
    (effect?.text ?? view.lead).trim() || t("brief.changes.changeDetails"),
  );
  const table: TableVisual | undefined = effect?.rows?.length
    ? {
        kind: ExplanationVisualKinds.TABLE,
        caption: headline,
        columns: [
          t("brief.changes.condition"),
          t("brief.changes.before"),
          t("brief.changes.after"),
        ],
        rows: effect.rows.map((row) => [row.condition, row.before, row.after]),
      }
    : undefined;

  return (
    <div className={styles["point"]} data-list={multiple || undefined}>
      <Heading id={headingId}>
        <InlineCodeText text={headline} />
      </Heading>
      {detail ? (
        <p>
          <InlineCodeText text={detail} />
        </p>
      ) : null}
      {mobile
        ? effect?.rows?.map((row, position) => (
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
      {!mobile && table ? (
        <div className={styles["values"]}>
          <VisualTable table={table} literalValues />
        </div>
      ) : null}
      {effect ? (
        <SupportingCode
          review={review}
          headingId={headingId}
          expanded={expanded}
          onToggle={onToggle}
          query={query}
          view={view}
          effect={effect}
        />
      ) : null}
    </div>
  );
}
