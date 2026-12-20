import { RequestBounds } from "contract";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ReviewPlanChoices,
  ReviewPlanTargetKinds,
  type ReviewPlanChoice,
} from "types/reviews";
import { Button } from "@web/components/Button";
import type { Brief } from "@web/features/brief/model";
import type { PlanScope, PrivatePlan } from "../../../session/plans/types";
import { usePlanWrite } from "../usePlanWrite";
import shared from "../MyReview.module.scss";
import styles from "./PlanForm.module.scss";

export interface PlanFormProps {
  scope: PlanScope;
  groups: Brief["changeGroups"];
  plans: readonly PrivatePlan[];
}
export function PlanForm({ scope, groups, plans }: PlanFormProps) {
  const { t } = useTranslation();
  const { save, failed, pending, resetFailure } = usePlanWrite(scope);
  const [group, setGroup] = useState("");
  const [wording, setWording] = useState("");
  if (failed !== undefined) {
    const recovered = plans.find((plan) => plan.id === failed.id);
    if (recovered !== undefined) {
      resetFailure();
      if (recovered.wording === wording.trim()) {
        setWording("");
      }
    }
  }
  const disabled = group === "" || pending;

  async function create(choice: ReviewPlanChoice) {
    const id = failed?.id ?? crypto.randomUUID();
    const target = { kind: ReviewPlanTargetKinds.QUESTION, id: group };
    const text = wording.trim();
    const body =
      text === "" ? { choice, target } : { choice, target, wording: text };
    if (await save(id, body)) {
      setWording("");
    }
  }
  return (
    <fieldset className={styles["form"]}>
      <legend>{t("review.plans.new")}</legend>
      <label>
        {t("review.plans.group")}
        <select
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
          maxLength={RequestBounds.REVIEW_PLAN_WORDING}
          rows={2}
          readOnly={pending}
          value={wording}
          onChange={(event) => setWording(event.target.value)}
        />
      </label>
      <div className={shared["actions"]}>
        <Button
          disabled={disabled}
          onClick={() => void create(ReviewPlanChoices.REVISIT)}
        >
          {t("review.plans.revisit")}
        </Button>
        <Button
          disabled={disabled}
          onClick={() => void create(ReviewPlanChoices.ENOUGH_FOR_NOW)}
        >
          {t("review.plans.enough")}
        </Button>
      </div>
      {pending ? <span role="status">{t("review.plans.saving")}</span> : null}
      {failed ? <span>{t(failed.copy)}</span> : null}
    </fieldset>
  );
}
