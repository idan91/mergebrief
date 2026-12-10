import { useId, type Ref } from "react";

import type { ConnectionFieldInput } from "./types";
import styles from "./ConnectionField.module.scss";

export interface ConnectionFieldProps {
  label: string;
  type: ConnectionFieldInput;
  value: string;
  onChange: (text: string) => void;
  inputRef: Ref<HTMLInputElement>;
  /** The refusal under the field; empty while there is none, so the alert stays in the tree. */
  problem: string;
  placeholder?: string | undefined;
  /** Says what the field takes, under it. */
  hint?: string | undefined;
  /** Text set after the input on its line, such as the domain a site label goes before. */
  suffix?: string | undefined;
  /** Another element that describes the field, such as advice under the form. */
  describedBy?: string | undefined;
}

/**
 * One text field of a Connection's form: its label, the input, an optional
 * suffix and hint, and its own refusal, which the input names as its
 * description. Nothing typed is completed, capitalised or spell checked.
 */
export function ConnectionField({
  label,
  type,
  value,
  onChange,
  inputRef,
  problem,
  placeholder,
  hint,
  suffix,
  describedBy,
}: ConnectionFieldProps) {
  const fieldId = useId();
  const problemId = useId();
  const hintId = useId();
  const descriptions = [
    problemId,
    hint === undefined ? undefined : hintId,
    describedBy,
  ].filter((id) => id !== undefined);

  return (
    <div className={styles["field"]}>
      <label className={styles["label"]} htmlFor={fieldId}>
        {label}
      </label>
      <div className={styles["line"]}>
        <input
          aria-describedby={descriptions.join(" ")}
          aria-invalid={problem === "" ? undefined : true}
          autoCapitalize="off"
          autoComplete="off"
          className={styles["input"]}
          id={fieldId}
          placeholder={placeholder}
          ref={inputRef}
          spellCheck={false}
          type={type}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
        {suffix === undefined ? undefined : (
          <span aria-hidden="true" className={styles["suffix"]}>
            {suffix}
          </span>
        )}
      </div>
      {hint === undefined ? undefined : (
        <p className={styles["hint"]} id={hintId}>
          {hint}
        </p>
      )}
      <p className={styles["problem"]} id={problemId} role="alert">
        {problem}
      </p>
    </div>
  );
}
