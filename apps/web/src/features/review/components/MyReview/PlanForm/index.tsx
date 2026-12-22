import { RequestBounds } from "contract";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ReviewPlanChoices } from "types/reviews";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { Button, ButtonSizes } from "@web/components/Button";
import type { Brief } from "@web/features/brief/model";
import type { PlanScope, PrivatePlan } from "../../../session/plans/types";
import type { PlanPanel } from "../../../utils/state";
import { usePlanFormFacade } from "./usePlanFormFacade";
import shared from "../MyReview.module.scss";
import styles from "./PlanForm.module.scss";

export interface PlanFormProps {
  scope: PlanScope;
  groups: Brief["changeGroups"];
  plans: readonly PrivatePlan[] | undefined;
  /** The group a reviewer asked about from the page; a new object asks again. */
  asked: PlanPanel | undefined;
  question: RefObject<HTMLTextAreaElement | null>;
}
export function PlanForm({
  scope,
  groups,
  plans,
  asked,
  question,
}: PlanFormProps) {
  const { t } = useTranslation();
  const {
    formId,
    trigger,
    picker,
    group,
    setGroup,
    wording,
    setWording,
    expanded,
    toggle,
    disabled,
    create,
    pending,
    failed,
    checkSave,
  } = usePlanFormFacade({ scope, plans, asked, question });
  if (!plans) {
    return null;
  }
  const action = expanded ? t("review.plans.hide") : t("review.plans.new");
  const icon = expanded ? IconNames.CARET_DOWN : IconNames.PLUS;
  const progress = failed
    ? t("review.plans.loading")
    : t("review.plans.saving");

  return (
    <>
      <Button
        size={ButtonSizes.SM}
        aria-expanded={expanded}
        aria-controls={expanded ? formId : undefined}
        ref={trigger}
        onClick={toggle}
      >
        <Icon name={icon} size={IconSizes.MD} />
        {action}
      </Button>
      {expanded ? (
        <fieldset id={formId} className={styles["form"]}>
          <legend className="sr-only">{t("review.plans.new")}</legend>
          <label>
            {t("review.plans.group")}
            <select
              ref={picker}
              disabled={pending}
              value={group}
              onChange={(event) => setGroup(event.target.value)}
            >
              <option value="">{t("review.plans.select")}</option>
              {groups.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("review.plans.question")}
            <textarea
              ref={question}
              maxLength={RequestBounds.REVIEW_PLAN_WORDING}
              rows={2}
              readOnly={pending}
              value={wording}
              onChange={(event) => setWording(event.target.value)}
            />
          </label>
          <div className={shared["actions"]}>
            <Button
              size={ButtonSizes.SM}
              disabled={disabled}
              onClick={() => void create(ReviewPlanChoices.REVISIT)}
            >
              {t("review.plans.revisit")}
            </Button>
            <Button
              size={ButtonSizes.SM}
              disabled={disabled}
              onClick={() => void create(ReviewPlanChoices.ENOUGH_FOR_NOW)}
            >
              {t("review.plans.enough")}
            </Button>
          </div>
          {pending ? <span role="status">{progress}</span> : null}
          {failed ? (
            <div className={shared["actions"]}>
              <span role="alert">{t(failed.copy)}</span>
              <Button
                size={ButtonSizes.SM}
                disabled={pending}
                onClick={() => void checkSave()}
              >
                {t("review.plans.reload")}
              </Button>
            </div>
          ) : null}
        </fieldset>
      ) : null}
    </>
  );
}
