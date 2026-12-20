import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ReviewPlanTargetKinds, ReviewPlanStatuses } from "types/reviews";
import { UnknownValues } from "@web/utils/open-enum/types";
import { buildReviewPlansQueryOptions } from "../../../session/plans/queries";
import type { PlanScope } from "../../../session/plans/types";
import { PlanActions } from "../PlanActions";

export interface OutcomePlanProps {
  scope: PlanScope;
  resultId: string;
  outcomeId: string;
}

export function OutcomePlan({ scope, resultId, outcomeId }: OutcomePlanProps) {
  const { t } = useTranslation();
  const query = useQuery(buildReviewPlansQueryOptions(scope));
  if (!query.isSuccess) {
    return null;
  }
  const id = resultId + ":" + outcomeId;
  const matches = query.data.plans.filter(({ lastVerified }) => {
    const { target, revision } = lastVerified;
    return (
      target.kind === ReviewPlanTargetKinds.OUTCOME &&
      target.id === id &&
      revision.baseSha === scope.base &&
      revision.headSha === scope.head
    );
  });
  const [plan] = matches;
  if (
    matches.length > 1 ||
    plan?.choice === UnknownValues.UNKNOWN ||
    (plan && plan.status !== ReviewPlanStatuses.ORIGINAL)
  ) {
    return <span>{t("review.plans.title")}</span>;
  }
  return <PlanActions scope={scope} plan={plan} outcomeId={id} />;
}
