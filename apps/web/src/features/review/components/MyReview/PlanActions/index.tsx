import { useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  ReviewPlanChoices,
  ReviewPlanTargetKinds,
  type ReviewPlanChoice,
} from "types/reviews";
import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { Menu } from "@web/components/Menu";
import type { PlanScope, PrivatePlan } from "../../../session/plans/types";
import { usePlanWrite } from "../usePlanWrite";
import shared from "../MyReview.module.scss";
import styles from "./PlanActions.module.scss";

export interface PlanActionsProps {
  scope: PlanScope;
  plan: PrivatePlan | undefined;
  outcomeId?: string;
  toggleId?: string;
  readOnly?: boolean;
  historical?: boolean;
}

export function PlanActions({
  scope,
  plan,
  outcomeId,
  toggleId,
  readOnly = false,
  historical,
}: PlanActionsProps) {
  const { t } = useTranslation();
  const { pending, failed, save, clear, reload } = usePlanWrite(scope);
  const trigger = useRef<HTMLButtonElement>(null);
  const revisit = plan?.choice === ReviewPlanChoices.REVISIT;
  const enough =
    !historical && plan?.choice === ReviewPlanChoices.ENOUGH_FOR_NOW;
  const progress = failed
    ? t("review.plans.loading")
    : t("review.plans.saving");
  const unsaved = outcomeId !== undefined && plan === undefined;
  const actionsLabel = unsaved
    ? t("review.plans.save")
    : t("review.plans.more");
  const moreLabel = enough ? undefined : actionsLabel;

  function choose(choice: ReviewPlanChoice) {
    if (plan) {
      const decision = { choice, expectedVersion: plan.version };
      const body = plan.wording
        ? { ...decision, wording: plan.wording }
        : decision;
      void save(plan.id, body);
    } else if (outcomeId) {
      const target = { kind: ReviewPlanTargetKinds.OUTCOME, id: outcomeId };
      void save(failed?.id ?? crypto.randomUUID(), { choice, target });
    }
  }

  async function remove() {
    if (!plan) {
      return;
    }
    const button = trigger.current;
    const cleared = await clear(plan);
    const active = document.activeElement;
    // The menu returns focus to its trigger, which a successful clear removes from the list.
    const lostFocus = button && !button.isConnected && active === document.body;
    if (cleared && toggleId && (button === active || lostFocus)) {
      document.getElementById(toggleId)?.focus();
    }
  }

  function checkSave() {
    trigger.current?.focus();
    void reload();
  }

  if (readOnly) {
    if (historical) {
      return null;
    }
    return (
      <span>
        {revisit ? t("review.plans.revisit") : t("review.plans.enough")}
      </span>
    );
  }

  return (
    <div
      className={shared["actions"]}
      role="group"
      aria-label={t("review.plans.private")}
    >
      {unsaved ? null : (
        <Button
          size={ButtonSizes.SM}
          disabled={pending || revisit}
          aria-pressed={revisit}
          onClick={() => choose(ReviewPlanChoices.REVISIT)}
        >
          {revisit ? <Icon name={IconNames.CHECK} size={IconSizes.SM} /> : null}
          {t("review.plans.revisit")}
        </Button>
      )}
      <Menu>
        <Menu.Trigger>
          <Button
            ref={trigger}
            size={ButtonSizes.SM}
            variant={enough ? ButtonVariants.SECONDARY : ButtonVariants.GHOST}
            aria-label={moreLabel}
            title={moreLabel}
            disabled={pending}
          >
            {enough ? (
              <>
                <Icon name={IconNames.CHECK} size={IconSizes.SM} />
                {t("review.plans.enough")}
                <Icon name={IconNames.CARET_DOWN} size={IconSizes.SM} />
              </>
            ) : (
              <Icon name={IconNames.DOTS_THREE} size={IconSizes.LG} />
            )}
          </Button>
        </Menu.Trigger>
        <Menu.Content className={styles["menu"]}>
          {unsaved ? (
            <Menu.Item
              disabled={pending}
              onSelect={() => choose(ReviewPlanChoices.REVISIT)}
            >
              {t("review.plans.revisit")}
            </Menu.Item>
          ) : null}
          {!enough ? (
            <Menu.Item
              disabled={pending}
              onSelect={() => choose(ReviewPlanChoices.ENOUGH_FOR_NOW)}
            >
              {t("review.plans.enough")}
            </Menu.Item>
          ) : null}
          {plan ? (
            <Menu.Item danger disabled={pending} onSelect={() => void remove()}>
              {t("review.plans.clear")}
            </Menu.Item>
          ) : null}
        </Menu.Content>
      </Menu>
      {pending ? <span role="status">{progress}</span> : null}
      {failed ? (
        <>
          <span role="alert">{t(failed.copy)}</span>
          <Button size={ButtonSizes.SM} disabled={pending} onClick={checkSave}>
            {t("review.plans.reload")}
          </Button>
        </>
      ) : null}
    </div>
  );
}
