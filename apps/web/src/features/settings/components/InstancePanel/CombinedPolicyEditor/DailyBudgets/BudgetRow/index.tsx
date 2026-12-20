import { useId } from "react";
import { useTranslation } from "react-i18next";
import { BudgetInput } from "../../BudgetInput";
import type { USAGE } from "../../consts";
import type { PolicyDraft } from "../../types";
import styles from "./BudgetRow.module.scss";

type Daily = PolicyDraft["daily"];

export interface BudgetRowProps {
  fields: readonly (typeof USAGE)[number][];
  scope: keyof Daily;
  limits: Daily["instance"];
  onEdit: (limits: Daily["instance"]) => void;
}

export function BudgetRow({ fields, scope, limits, onEdit }: BudgetRowProps) {
  const { t } = useTranslation();
  const id = useId();
  const hintId = useId();
  return (
    <div
      role="group"
      aria-labelledby={id}
      aria-describedby={hintId}
      className={styles["row"]}
    >
      <div>
        <div className={styles["name"]} id={id}>
          {t(`instance.combined.${scope}`)}
        </div>
        <p id={hintId}>{t(`instance.combined.budgets.${scope}`)}</p>
      </div>
      <div className={styles["fields"]}>
        {fields.map((field) => {
          const fieldId = `${id}-${field}`;
          const currency = field === "micros";
          return (
            <div className={styles["field"]} key={field}>
              <label htmlFor={fieldId}>
                {currency
                  ? t("instance.combined.budgets.cost")
                  : t(`instance.combined.${field}`)}
              </label>
              <BudgetInput
                id={fieldId}
                hintId={hintId}
                amount={limits[field]}
                currency={currency}
                onEdit={(value) => onEdit({ ...limits, [field]: value })}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
