import { useTranslation } from "react-i18next";
import { ReviewPlanChoices, type ReviewPlanChoice } from "types/reviews";
import { Button, ButtonVariants } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { UnknownValues } from "@web/utils/open-enum/types";
import type { PlanScope, PrivatePlan } from "../../../session/plans/types";
import { usePlanWrite } from "../usePlanWrite";
import { PlanDetails } from "./PlanDetails";
import shared from "../MyReview.module.scss";
import styles from "./PlanItem.module.scss";

export interface PlanItemProps {
  plan: PrivatePlan;
  scope: PlanScope;
  readOnly: boolean;
  toggleId: string;
  outcomeTitles: ReadonlyMap<string, string>;
  titles: ReadonlyMap<string, string>;
  jumpToGroup: (id: string) => void;
}

export function PlanItem({
  plan,
  scope,
  readOnly,
  toggleId,
  outcomeTitles,
  titles,
  jumpToGroup,
}: PlanItemProps) {
  const { t } = useTranslation();
  const { save, clear, pending, failed } = usePlanWrite(scope);
  const revisit = plan.choice === ReviewPlanChoices.REVISIT;
  const decidedAt = plan.decidedAtRevision;
  const previous =
    decidedAt.baseSha !== scope.base || decidedAt.headSha !== scope.head;
  const wasEnough = plan.choice === ReviewPlanChoices.ENOUGH_FOR_NOW;
  const enough = wasEnough && !previous;
  const historical = wasEnough && previous;
  const unknown =
    plan.choice === UnknownValues.UNKNOWN ||
    plan.status === UnknownValues.UNKNOWN;
  const unsupported =
    unknown ||
    plan.original.target.kind === UnknownValues.UNKNOWN ||
    plan.lastVerified.target.kind === UnknownValues.UNKNOWN;
  const disabled = readOnly || pending;
  const check = <Icon name={IconNames.CHECK} size={IconSizes.SM} />;
  const wording = plan.wording ?? plan.original.target.id;

  function change(choice: ReviewPlanChoice) {
    const decision = { choice, expectedVersion: plan.version };
    const body =
      plan.wording === undefined
        ? decision
        : { ...decision, wording: plan.wording };
    void save(plan.id, body);
  }

  async function remove(button: HTMLButtonElement) {
    const hadFocus = button === document.activeElement;
    const cleared = await clear(plan);
    // The cache notification may have unmounted the focused button already.
    const active = document.activeElement;
    const lostFocus =
      hadFocus && !button.isConnected && active === document.body;
    if (cleared && (button === active || lostFocus)) {
      document.getElementById(toggleId)?.focus();
    }
  }

  return (
    <fieldset className={styles["item"]}>
      <legend>{wording}</legend>
      {historical ? (
        <span>{t("review.plans.earlier", { index: decidedAt.headIndex })}</span>
      ) : null}
      <PlanDetails
        plan={plan}
        scope={scope}
        outcomeTitles={outcomeTitles}
        titles={titles}
        jumpToGroup={jumpToGroup}
      />
      {unsupported ? (
        <span>{t("review.plans.unknown")}</span>
      ) : (
        <div className={shared["actions"]}>
          <Button
            aria-pressed={revisit}
            disabled={disabled || revisit}
            onClick={() => change(ReviewPlanChoices.REVISIT)}
          >
            {revisit ? check : null}
            {t("review.plans.revisit")}
          </Button>
          <Button
            aria-pressed={enough}
            disabled={disabled || enough}
            onClick={() => change(ReviewPlanChoices.ENOUGH_FOR_NOW)}
          >
            {enough ? check : null}
            {t("review.plans.enough")}
          </Button>
          {!readOnly ? (
            <Button
              disabled={pending}
              variant={ButtonVariants.GHOST_DANGER}
              onClick={(event) => void remove(event.currentTarget)}
            >
              {t("review.plans.clear")}
            </Button>
          ) : null}
        </div>
      )}
      {pending ? <span role="status">{t("review.plans.saving")}</span> : null}
      {failed ? <span>{t(failed.copy)}</span> : null}
    </fieldset>
  );
}
