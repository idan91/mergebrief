import { useTranslation } from "react-i18next";
import { ReviewPlanStatuses, ReviewPlanTargetKinds } from "types/reviews";
import { Button, ButtonVariants } from "@web/components/Button";
import type { PlanScope, PrivatePlan } from "../../../../session/plans/types";
import { UnknownValues } from "@web/utils/open-enum/types";
import styles from "./PlanDetails.module.scss";

export interface PlanDetailsProps {
  plan: PrivatePlan;
  scope: PlanScope;
  outcomeTitles: ReadonlyMap<string, string>;
  titles: ReadonlyMap<string, string>;
  jumpToGroup: (id: string) => void;
}

export function PlanDetails({
  plan,
  scope,
  outcomeTitles,
  titles,
  jumpToGroup,
}: PlanDetailsProps) {
  const { t } = useTranslation();
  const { original, lastVerified, status, attribution } = plan;
  const { revision, target } = lastVerified;
  const current =
    scope.base === revision.baseSha && scope.head === revision.headSha;
  const placed =
    status !== ReviewPlanStatuses.PROVISIONAL &&
    status !== UnknownValues.UNKNOWN;
  const question =
    target.kind === ReviewPlanTargetKinds.QUESTION &&
    original.target.kind === ReviewPlanTargetKinds.QUESTION;
  const outcome =
    target.kind === ReviewPlanTargetKinds.OUTCOME &&
    original.target.kind === ReviewPlanTargetKinds.OUTCOME;
  const labels = outcome ? outcomeTitles : titles;
  const title =
    placed && (outcome || question) && current
      ? labels.get(target.id)
      : undefined;
  function jump() {
    if (outcome) {
      document.getElementById(`combined-outcome-${target.id}`)?.focus();
      return;
    }
    jumpToGroup(target.id);
  }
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
      {title === undefined ? (
        <strong>{t("review.plans.unplaced")}</strong>
      ) : (
        <Button variant={ButtonVariants.QUIET} onClick={jump}>
          {title}
        </Button>
      )}
      {verified ? <span>{t("review.plans.verified")}</span> : null}
      {changed ? <strong>{t("review.plans.changed")}</strong> : null}
      <span>{source}</span>
      {before ? (
        <span>{t("review.plans.before", { conditions: before })}</span>
      ) : null}
      {changed && now ? (
        <span>{t("review.plans.now", { conditions: now })}</span>
      ) : null}
      {evidence ? (
        <span>{t("review.plans.evidence", { evidence })}</span>
      ) : null}
      {attribution?.checker ? (
        <span>{t("review.plans.checker", { name: attribution.checker })}</span>
      ) : null}
      {attribution?.decisionMaker ? (
        <span>
          {t("review.plans.decisionMaker", { name: attribution.decisionMaker })}
        </span>
      ) : null}
      {attribution?.recorder ? (
        <span>
          {t("review.plans.recorder", { name: attribution.recorder })}
        </span>
      ) : null}
    </div>
  );
}
