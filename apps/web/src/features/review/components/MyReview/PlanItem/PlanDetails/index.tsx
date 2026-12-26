import { useTranslation } from "react-i18next";
import { ReviewPlanStatuses, ReviewPlanTargetKinds } from "types/reviews";
import { Button, ButtonVariants } from "@web/components/Button";
import type { PrivatePlan } from "../../../../session/plans/types";
import styles from "./PlanDetails.module.scss";

export interface PlanDetailsProps {
  plan: PrivatePlan;
  title: string | undefined;
  jumpToGroup: (id: string) => void;
  onLeave: () => void;
}

export function PlanDetails({
  plan,
  title,
  jumpToGroup,
  onLeave,
}: PlanDetailsProps) {
  const { t } = useTranslation();
  const { original, lastVerified, status, attribution } = plan;
  const { target } = lastVerified;
  function jump() {
    onLeave();
    if (target.kind === ReviewPlanTargetKinds.OUTCOME) {
      document.getElementById(`combined-outcome-${target.id}`)?.focus();
      return;
    }
    jumpToGroup(target.id);
  }
  const revision = t("review.plans.revision", {
    index: original.revision.headIndex,
  });
  const source = t("review.plans.original", {
    index: original.revision.headIndex,
    base: original.revision.baseSha,
    head: original.revision.headSha,
    target: original.target.id,
  });
  const before = original.assumptions.join(" · ");
  const now = lastVerified.assumptions.join(" · ");
  const evidence = original.evidence.join(" · ");
  const changed =
    status === ReviewPlanStatuses.PREMISE_CHANGED && title !== undefined;
  const verified =
    status === ReviewPlanStatuses.VERIFIED && title !== undefined;
  return (
    <div className={styles["details"]}>
      {verified ? <span>{t("review.plans.verified")}</span> : null}
      {changed ? <strong>{t("review.plans.changed")}</strong> : null}
      {before ? (
        <span>{t("review.plans.before", { conditions: before })}</span>
      ) : null}
      {changed && now ? (
        <span>{t("review.plans.now", { conditions: now })}</span>
      ) : null}
      {title === undefined ? (
        <strong>{t("review.plans.unplaced")}</strong>
      ) : (
        <Button variant={ButtonVariants.QUIET} onClick={jump}>
          {title}
        </Button>
      )}
      <details open={title === undefined}>
        <summary>{revision}</summary>
        <span>{source}</span>
        {evidence ? (
          <span>{t("review.plans.evidence", { evidence })}</span>
        ) : null}
        {attribution?.checker ? (
          <span>
            {t("review.plans.checker", { name: attribution.checker })}
          </span>
        ) : null}
        {attribution?.decisionMaker ? (
          <span>
            {t("review.plans.decisionMaker", {
              name: attribution.decisionMaker,
            })}
          </span>
        ) : null}
        {attribution?.recorder ? (
          <span>
            {t("review.plans.recorder", { name: attribution.recorder })}
          </span>
        ) : null}
      </details>
    </div>
  );
}
