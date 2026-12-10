import { SETTINGS_PASSPHRASE_MAX_LENGTH } from "contract";
import type { TranslationKey } from "i18n";
import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";

import styles from "./PassphraseField.module.scss";

export interface PassphraseFieldProps {
  ref: Ref<HTMLInputElement>;
  value: string;
  /** Why the passphrase cannot go yet; read out through the field's alert. */
  problem: TranslationKey | undefined;
  /** Held in place while the sign-in window is open, so the dialog keeps its shape. */
  readOnly?: boolean;
  onEdit: (text: string) => void;
}

/**
 * The host passphrase field. The alert under it stays in the tree while
 * empty, so a problem that arrives is read out, and the field names it as
 * its description.
 */
export function PassphraseField({
  ref,
  value,
  problem,
  readOnly = false,
  onEdit,
}: PassphraseFieldProps) {
  const { t } = useTranslation();
  const inputId = useId();
  const hintId = useId();
  const problemId = useId();
  const invalid = problem === undefined ? undefined : true;

  return (
    <div className={styles["field"]}>
      <label className={styles["label"]} htmlFor={inputId}>
        {t("instance.passphrase.label")}
      </label>
      <input
        aria-describedby={`${hintId} ${problemId}`}
        aria-invalid={invalid}
        autoComplete="off"
        className={styles["input"]}
        id={inputId}
        maxLength={SETTINGS_PASSPHRASE_MAX_LENGTH}
        readOnly={readOnly}
        ref={ref}
        type="password"
        value={value}
        onChange={(event) => {
          onEdit(event.target.value);
        }}
      />
      <p className={styles["hint"]} id={hintId}>
        {t("instance.passphrase.hint")}
      </p>
      <p className={styles["problem"]} id={problemId} role="alert">
        {problem === undefined ? undefined : t(problem)}
      </p>
    </div>
  );
}
