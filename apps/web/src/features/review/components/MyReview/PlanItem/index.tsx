import { useTranslation } from "react-i18next";
import { ReviewPlanChoices } from "types/reviews";
import { UnknownValues } from "@web/utils/open-enum/types";
import type { PlanScope, PrivatePlan } from "../../../session/plans/types";
import { PlanActions } from "../PlanActions";
import { PlanDetails } from "./PlanDetails";
import styles from "./PlanItem.module.scss";

export interface PlanItemProps {
  plan: PrivatePlan;
  scope: PlanScope;
  readOnly: boolean;
  toggleId: string;
  title: string | undefined;
  jumpToGroup: (id: string) => void;
  onLeave: () => void;
}

export function PlanItem({
  plan,
  scope,
  readOnly,
  toggleId,
  title,
  jumpToGroup,
  onLeave,
}: PlanItemProps) {
  const { t } = useTranslation();
  const decidedAt = plan.decidedAtRevision;
  const previous =
    decidedAt.baseSha !== scope.base || decidedAt.headSha !== scope.head;
  const wasEnough = plan.choice === ReviewPlanChoices.ENOUGH_FOR_NOW;
  const historical = wasEnough && previous;
  const unknown =
    plan.choice === UnknownValues.UNKNOWN ||
    plan.status === UnknownValues.UNKNOWN;
  const unsupported =
    unknown ||
    plan.original.target.kind === UnknownValues.UNKNOWN ||
    plan.lastVerified.target.kind === UnknownValues.UNKNOWN;
  const wording = plan.wording ?? title ?? plan.original.target.id;
  const hideLegend = !plan.wording && title !== undefined;

  return (
    <fieldset className={styles["item"]}>
      <legend className={hideLegend ? "sr-only" : undefined}>{wording}</legend>
      {historical ? (
        <span>{t("review.plans.earlier", { index: decidedAt.headIndex })}</span>
      ) : null}
      <PlanDetails
        onLeave={onLeave}
        plan={plan}
        title={title}
        jumpToGroup={jumpToGroup}
      />
      {unsupported ? (
        <span>{t("review.plans.unknown")}</span>
      ) : (
        <PlanActions
          scope={scope}
          plan={plan}
          readOnly={readOnly}
          historical={historical}
          toggleId={toggleId}
        />
      )}
    </fieldset>
  );
}
