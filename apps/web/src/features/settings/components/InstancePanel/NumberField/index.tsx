import { useId, type ReactNode, type Ref } from "react";
import type { ValueOf } from "types";

import styles from "./NumberField.module.scss";

/** The keypad a touch keyboard opens with. */
export const NumberKeypads = {
  WHOLE: "numeric",
  DECIMAL: "decimal",
} as const;
export type NumberKeypad = ValueOf<typeof NumberKeypads>;

export interface NumberFieldProps {
  id: string;
  ref: Ref<HTMLInputElement>;
  /** The text as typed; the field never rewrites it. */
  value: string;
  /** What the number counts, after the field. */
  unit: string;
  keypad: NumberKeypad;
  /** The id of the hint that says what the number sets; absent while that hint is off the page. */
  hintId: string | undefined;
  /** Why the text cannot be saved; read out through the field's alert. */
  problem: string | undefined;
  disabled?: boolean;
  /** Drawn on the field's line after the unit, such as an action for the value. */
  trailing?: ReactNode;
  onEdit: (text: string) => void;
}

/**
 * A short field for one number, with its unit after it. It is a text field
 * with a number keypad: a number input reports text it cannot parse as
 * empty, and an empty field is a value some settings save. The alert under
 * it stays in the tree while empty, so a problem that arrives is read out,
 * and the field names its unit, its hint and the problem as its description.
 */
export function NumberField({
  id,
  ref,
  value,
  unit,
  keypad,
  hintId,
  problem,
  disabled = false,
  trailing,
  onEdit,
}: NumberFieldProps) {
  const unitId = useId();
  const problemId = useId();
  const invalid = problem === undefined ? undefined : true;
  const describedBy = [unitId, hintId, problemId]
    .filter((part) => part !== undefined)
    .join(" ");

  return (
    <div className={styles["field"]}>
      <div className={styles["entry"]}>
        <input
          aria-describedby={describedBy}
          aria-invalid={invalid}
          autoComplete="off"
          className={styles["input"]}
          disabled={disabled}
          id={id}
          inputMode={keypad}
          ref={ref}
          type="text"
          value={value}
          onChange={(event) => {
            onEdit(event.target.value);
          }}
        />
        <span className={styles["unit"]} id={unitId}>
          {unit}
        </span>
        {trailing}
      </div>
      <p className={styles["problem"]} id={problemId} role="alert">
        {problem}
      </p>
    </div>
  );
}
