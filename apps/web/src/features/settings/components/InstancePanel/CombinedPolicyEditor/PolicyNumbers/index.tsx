import { useId } from "react";
import { useTranslation } from "react-i18next";
import { GeneratorKnobLimits } from "types/generator-config";
import { BudgetInput } from "../BudgetInput";
import { NumberField } from "../../NumberField";
import { NumberKeypads } from "../../NumberField/types";
import type { LIMITS, RESERVES, PRICES, USAGE } from "../consts";
import styles from "./PolicyNumbers.module.scss";

type Field = (
  | typeof LIMITS
  | typeof RESERVES
  | typeof PRICES
  | typeof USAGE
)[number];

export interface PolicyNumbersProps<Values, Key extends Field & keyof Values> {
  label: string;
  fields: readonly Key[];
  values: Values;
  minimum?: number;
  optional?: boolean;
  onEdit: (next: Values) => void;
}

export function PolicyNumbers<Values, Key extends Field & keyof Values>({
  label,
  fields,
  values,
  minimum = 1,
  optional = false,
  onEdit,
}: PolicyNumbersProps<Values, Key>) {
  const { t } = useTranslation();
  const prefix = useId();
  return (
    <fieldset className={styles["fields"]}>
      <legend>{label}</legend>
      {fields.map((field) => {
        const id = `${prefix}-${field}`;
        const max =
          field === "timeoutMs"
            ? GeneratorKnobLimits.MAX_TIMEOUT_MS
            : Number.MAX_SAFE_INTEGER;
        const value = values[field];
        const currency =
          field === "micros" ||
          field === "inputMicrosPerMillion" ||
          field === "outputMicrosPerMillion";
        if (currency) {
          const fieldLabel =
            field === "micros"
              ? t("instance.combined.budgets.cost")
              : t(`instance.combined.${field}`);
          const amount =
            typeof value === "string" || typeof value === "number"
              ? value
              : undefined;
          return (
            <div key={field} className={styles["field"]}>
              <label htmlFor={id}>{fieldLabel}</label>
              <BudgetInput
                id={id}
                currency
                amount={amount}
                positive={minimum > 0}
                optional={optional}
                onEdit={(next) =>
                  onEdit({
                    ...values,
                    [field]: optional && next === "" ? undefined : next,
                  })
                }
              />
            </div>
          );
        }
        const problem =
          typeof value === "string"
            ? t("instance.combined.range", { min: minimum, max })
            : undefined;
        function edit(text: string) {
          if (optional && text === "") {
            onEdit({ ...values, [field]: undefined });
            return;
          }
          const number = Number(text);
          const valid =
            /^[0-9]+$/.test(text) && number >= minimum && number <= max;
          onEdit({ ...values, [field]: valid ? number : text });
        }
        const text = String(value ?? "");
        return (
          <div key={field} className={styles["field"]}>
            <label htmlFor={id}>{t(`instance.combined.${field}`)}</label>
            <NumberField
              id={id}
              hintId={undefined}
              ref={null}
              unit=""
              keypad={NumberKeypads.WHOLE}
              problem={problem}
              value={text}
              onEdit={edit}
            />
          </div>
        );
      })}
    </fieldset>
  );
}
