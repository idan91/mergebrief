import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { RequestBounds } from "contract";
import {
  ReviewPlanChoices,
  ReviewPlanTargetKinds,
  ReviewPlanStatuses,
  type ReviewPlanChoice,
} from "types/reviews";
import { Button, ButtonSizes } from "@web/components/Button";
import { UnknownValues } from "@web/utils/open-enum/types";
import { buildReviewPlansQueryOptions } from "../../../session/plans/queries";
import type { PlanScope } from "../../../session/plans/types";
import { usePlanWrite } from "../usePlanWrite";
import shared from "../MyReview.module.scss";

export interface OutcomePlanProps {
  scope: PlanScope;
  resultId: string;
  outcomeId: string;
  title: string;
}

export function OutcomePlan({
  scope,
  resultId,
  outcomeId,
  title,
}: OutcomePlanProps) {
  const { t } = useTranslation();
  const query = useQuery(buildReviewPlansQueryOptions(scope));
  const { pending, failed, save } = usePlanWrite(scope);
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
  const revisit = plan?.choice === ReviewPlanChoices.REVISIT;
  const enough = plan?.choice === ReviewPlanChoices.ENOUGH_FOR_NOW;
  function choose(choice: ReviewPlanChoice) {
    if (plan) {
      const decision = { choice, expectedVersion: plan.version };
      const body = plan.wording
        ? { ...decision, wording: plan.wording }
        : decision;
      void save(plan.id, body);
      return;
    }
    const target = { kind: ReviewPlanTargetKinds.OUTCOME, id };
    const wording = title.slice(0, RequestBounds.REVIEW_PLAN_WORDING);
    void save(failed?.id ?? crypto.randomUUID(), { choice, target, wording });
  }
  return (
    <div
      className={shared["actions"]}
      role="group"
      aria-label={t("review.plans.private")}
    >
      <Button
        size={ButtonSizes.SM}
        disabled={pending || revisit}
        aria-pressed={revisit}
        onClick={() => choose(ReviewPlanChoices.REVISIT)}
      >
        {t("review.plans.revisit")}
      </Button>
      <Button
        size={ButtonSizes.SM}
        disabled={pending || enough}
        aria-pressed={enough}
        onClick={() => choose(ReviewPlanChoices.ENOUGH_FOR_NOW)}
      >
        {t("review.plans.enough")}
      </Button>
      {pending ? <span role="status">{t("review.plans.saving")}</span> : null}
      {failed ? <span role="alert">{t(failed.copy)}</span> : null}
    </div>
  );
}
