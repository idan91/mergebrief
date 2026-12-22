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

const PLAN_CHOICES = [
  { choice: ReviewPlanChoices.REVISIT, copy: "review.plans.revisit" },
  { choice: ReviewPlanChoices.ENOUGH_FOR_NOW, copy: "review.plans.enough" },
] as const;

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
  // A choice made on an earlier revision is history, not the current answer.
  const current = historical
    ? undefined
    : PLAN_CHOICES.find(({ choice }) => choice === plan?.choice);
  const others = PLAN_CHOICES.filter((option) => option !== current);
  const progress = failed
    ? t("review.plans.loading")
    : t("review.plans.saving");
  const actionsLabel = plan ? t("review.plans.more") : t("review.plans.save");
  const saved = current ? "" : undefined;
  const menuLabel = current ? undefined : actionsLabel;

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
    return current ? <span>{t(current.copy)}</span> : null;
  }

  return (
    <div
      className={shared["actions"]}
      role="group"
      aria-label={t("review.plans.private")}
    >
      <Menu>
        <Menu.Trigger>
          <Button
            ref={trigger}
            className={styles["trigger"]}
            data-saved={saved}
            size={ButtonSizes.SM}
            variant={current ? ButtonVariants.SECONDARY : ButtonVariants.GHOST}
            aria-label={menuLabel}
            title={menuLabel}
            disabled={pending}
          >
            {current ? (
              <>
                <Icon name={IconNames.CHECK} size={IconSizes.SM} />
                {t(current.copy)}
                <Icon name={IconNames.CARET_DOWN} size={IconSizes.SM} />
              </>
            ) : (
              <Icon name={IconNames.DOTS_THREE} size={IconSizes.LG} />
            )}
          </Button>
        </Menu.Trigger>
        <Menu.Content className={styles["menu"]}>
          {others.map((option) => (
            <Menu.Item
              key={option.choice}
              disabled={pending}
              onSelect={() => choose(option.choice)}
            >
              {t(option.copy)}
            </Menu.Item>
          ))}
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
