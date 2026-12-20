import { useState } from "react";
import { useTranslation } from "react-i18next";
import { NumberField } from "../../NumberField";
import { NumberKeypads } from "../../NumberField/types";
import { formatCost } from "@web/utils/format-cost";
import { parseCost, parseCount } from "./utils";

interface BudgetInputProps {
  id: string;
  hintId?: string;
  amount: number | string | undefined;
  currency: boolean;
  optional?: boolean;
  positive?: boolean;
  onEdit: (value: number | string) => void;
}

export function BudgetInput({
  id,
  hintId,
  amount,
  currency,
  optional,
  positive,
  onEdit,
}: BudgetInputProps) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<{ text: string; value: number }>();
  const formatted =
    currency && typeof amount === "number"
      ? formatCost(amount)
      : String(amount ?? "");
  const value = editing && editing.value === amount ? editing.text : formatted;
  const parse = currency ? parseCost : parseCount;
  const invalid =
    typeof amount === "string" && (amount !== "" || !optional)
      ? parse(value)
      : undefined;
  let problem = invalid?.ok === false ? t(invalid.error) : undefined;
  if (positive && invalid?.ok && invalid.value === 0) {
    problem = t("instance.combined.positivePrice");
  }

  function edit(text: string) {
    const next = parse(text);
    if (!next.ok || (positive && next.value === 0)) {
      setEditing(undefined);
      onEdit(text);
      return;
    }
    setEditing({ text, value: next.value });
    onEdit(next.value);
  }

  return (
    <div onBlur={() => setEditing(undefined)}>
      <NumberField
        id={id}
        ref={null}
        value={value}
        keypad={currency ? NumberKeypads.DECIMAL : NumberKeypads.WHOLE}
        hintId={hintId}
        problem={problem}
        unit=""
        onEdit={edit}
      />
    </div>
  );
}
