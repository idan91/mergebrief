import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { RevisionEffect } from "brief-core/types";
import { Markdown } from "@web/components/Markdown";
import type { ComparisonQuery } from "../../../../model/comparison/comparison-query";
import type { RevisionPresentation } from "../../../../model/comparison/revision-explanation";
import { useSnippets } from "../../../hooks/useSnippets";
import { SnippetSwitch } from "../../SnippetSwitch";
import { SectionHeading } from "../../SectionHeading";
import { DeltaContext } from "../DeltaContext";
import { markComparison } from "../comparison/useRevisionTiming";
import type { EvidenceReview } from "./SupportingCode/utils";
import { RevisionPoint } from "./RevisionPoint";
import { RevisionSummary } from "./RevisionSummary";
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
  const headingId = useId();
  const points =
    view?.effects.map((effect, index) => ({ id: String(index), effect })) ?? [];
  const snippets = useSnippets(points);
  if (!view || (!collapsed && !view.delta && !view.narrative)) {
    return null;
  }
  const { baseline, head } = view;
  const hasRange = baseline !== undefined && head !== undefined;
  const count = points.length;
  const multiple = count > 1;
  const nested = collapsed || multiple;
  function markOpening(id: string, effect: RevisionEffect | undefined) {
    if (effect && !snippets.expanded.has(id)) {
      markComparison("evidence.open", { related: Boolean(effect.related) });
    }
  }
  function toggleAll() {
    for (const { id, effect } of points) {
      markOpening(id, effect);
    }
    snippets.toggleAll();
  }
  const snippetSwitch = multiple ? (
    <SnippetSwitch
      checked={snippets.all}
      onToggle={toggleAll}
      describedBy={headingId}
    />
  ) : null;
  const proseOnly = count === 0 && !view.message;
  const showMarkdown = proseOnly && Boolean(view.delta);
  const visible =
    proseOnly && !view.delta ? [{ id: "lead", effect: undefined }] : points;
  const body = (
    <div className={styles["body"]} data-list={multiple || undefined}>
      {view.message ? <p role="status">{t(view.message)}</p> : null}
      {showMarkdown ? <Markdown content={view.lead} /> : null}
      {visible.map(({ id, effect }) => (
        <RevisionPoint
          key={id}
          effect={effect}
          nested={nested}
          expanded={snippets.expanded.has(id)}
          onToggle={() => {
            markOpening(id, effect);
            snippets.toggle(id);
          }}
          view={view}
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
        <RevisionSummary view={view} headingId={headingId}>
          {snippetSwitch}
        </RevisionSummary>
        {body}
      </details>
    );
  }
  return (
    <section
      className={styles["account"]}
      aria-labelledby={multiple ? headingId : undefined}
      tabIndex={-1}
      data-revision-heading=""
    >
      {!hasRange ? <p className={styles["label"]}>{t(view.title)}</p> : null}
      {multiple ? (
        <SectionHeading
          id={headingId}
          level={2}
          title={t("brief.changes.revisionChanges")}
          count={count}
        >
          {snippetSwitch}
        </SectionHeading>
      ) : null}
      {body}
    </section>
  );
}
